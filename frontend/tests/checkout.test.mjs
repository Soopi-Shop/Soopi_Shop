import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let server, checkout, api, Checkout, ToastViewport, clearToasts, AuthContext, requests;

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  checkout = await server.ssrLoadModule('/src/lib/checkout.ts');
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  ({ Checkout } = await server.ssrLoadModule('/src/pages/Checkout.tsx'));
  ({ ToastViewport } = await server.ssrLoadModule('/src/components/ToastViewport.tsx'));
  ({ clearToasts } = await server.ssrLoadModule('/src/lib/toast.ts'));
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
});

after(async () => { await server?.close(); });

afterEach(() => {
  clearToasts();
});

beforeEach(() => {
  requests = [];
  api.defaults.adapter = async config => {
    requests.push(config);
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
  };
});

test('checkout API uses authenticated customer endpoints and server totals', async () => {
  const getToken = async () => 'fresh-checkout-token';
  const context = {
    addresses: [], items: [], subtotal: 0, shippingFee: 0, finalTotal: 0,
  };
  const preview = { subtotal: 100, voucherDiscount: 10, shippingFee: 0, finalTotal: 90 };
  const result = {
    order: { id: 8, orderCode: 'ORD-8', status: 'PENDING', paymentStatus: 'UNPAID', finalTotal: 90 },
    paymentAttempt: {
      paymentId: 9, transactionRef: 'txn', provider: 'MOCK_GATEWAY', status: 'PENDING', redirectUrl: null,
    },
  };
  api.defaults.adapter = async config => {
    requests.push(config);
    const data = config.url === '/checkout/context' ? context
      : config.url === '/checkout/preview' ? preview
        : config.url === '/checkout/orders' ? result : {};
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data } };
  };

  assert.deepEqual(await checkout.fetchCheckoutContext(getToken), context);
  assert.deepEqual(await checkout.previewCheckout(getToken, ' SAVE10 '), preview);
  assert.deepEqual(await checkout.createCheckoutOrder(getToken, {
    addressId: 4, paymentMethod: 'SANDBOX', voucherCode: 'SAVE10',
  }, 'checkout-key-1'), result);
  await checkout.completeMockPayment(getToken, 9, 'SUCCESS');
  await checkout.createCodPaymentAttempt(getToken, 8);

  assert.deepEqual(requests.map(request => request.url), [
    '/checkout/context', '/checkout/preview', '/checkout/orders', '/payments/9/mock-result',
    '/orders/8/payments',
  ]);
  assert.deepEqual(requests.map(request => request.headers.get('Authorization')), Array(5).fill('Bearer fresh-checkout-token'));
  assert.equal(requests[2].headers.get('Idempotency-Key'), 'checkout-key-1');
  assert.deepEqual(JSON.parse(requests[1].data), { voucherCode: 'SAVE10' });
  assert.deepEqual(JSON.parse(requests[2].data), { addressId: 4, paymentMethod: 'SANDBOX', voucherCode: 'SAVE10' });
  assert.deepEqual(JSON.parse(requests[3].data), { result: 'SUCCESS' });
  assert.deepEqual(JSON.parse(requests[4].data), { provider: 'COD' });
});

test('checkout renders saved addresses, inline address option, totals and payment choices', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['checkout-context', 12], {
    addresses: [{
      id: 4, recipientName: 'Nguyễn An', recipientPhone: '0900000000',
      province: 'Hồ Chí Minh', district: 'Quận 1', ward: 'Phường 1',
      streetAddress: '1 Đường A', isDefault: true,
    }],
    items: [{
      productId: 1, variantId: 2, productName: 'CPU', variantName: 'Tray', sku: 'CPU-1',
      listPrice: 1200000, unitPrice: 1000000, quantity: 2, lineSubtotal: 2000000,
    }],
    subtotal: 2000000, shippingFee: 0, finalTotal: 2000000,
  });
  const auth = {
    isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: false, currentUserId: 12,
    profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'token',
  };
  const html = renderToString(h(AuthContext.Provider, { value: auth },
    h(QueryClientProvider, { client },
      h(MemoryRouter, null, h(Checkout)))));

  assert.match(html, /Thanh toán/);
  assert.match(html, /Nguyễn An/);
  assert.match(html, /Nhập địa chỉ giao hàng khác/);
  assert.match(html, /CPU<!-- --> · <!-- -->Tray/);
  assert.match(html, /Thanh toán khi nhận hàng \(COD\)/);
  assert.match(html, /Payment Sandbox/);
  assert.match(html, /2\.000\.000<!-- --> ₫/);
  assert.match(html, /Đặt mua/);
});

test('checkout shows the server shipping fee and total before any voucher is applied', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['checkout-context', 12], {
    addresses: [],
    items: [{
      productId: 1, variantId: 2, productName: 'RAM', variantName: '8GB', sku: 'RAM-1',
      listPrice: 500000, unitPrice: 500000, quantity: 1, lineSubtotal: 500000,
    }],
    subtotal: 500000, shippingFee: 30000, finalTotal: 530000,
  });
  const auth = {
    isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: false, role: 'CUSTOMER', currentUserId: 12,
    profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'token',
  };
  const html = renderToString(h(AuthContext.Provider, { value: auth },
    h(QueryClientProvider, { client }, h(MemoryRouter, null, h(Checkout))))).replaceAll('<!-- -->', '');

  assert.match(html, /Phí vận chuyển<\/dt><dd>30\.000 ₫/);
  assert.match(html, /Tổng thanh toán<\/dt><dd>530\.000 ₫/);
});

test('checkout pre-fills voucherCode forwarded from Cart router state', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['checkout-context', 12], {
    addresses: [{
      id: 4, recipientName: 'Nguyễn An', recipientPhone: '0900000000',
      province: 'Hồ Chí Minh', district: 'Quận 1', ward: 'Phường 1',
      streetAddress: '1 Đường A', isDefault: true,
    }],
    items: [{
      productId: 1, variantId: 2, productName: 'CPU', variantName: 'Tray', sku: 'CPU-1',
      listPrice: 1200000, unitPrice: 1000000, quantity: 2, lineSubtotal: 2000000,
    }],
    subtotal: 2000000, shippingFee: 0, finalTotal: 2000000,
  });
  const auth = {
    isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: false, role: 'CUSTOMER', currentUserId: 12,
    profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'token',
  };
  const html = renderToString(h(AuthContext.Provider, { value: auth },
    h(QueryClientProvider, { client },
      h(MemoryRouter, { initialEntries: [{ pathname: '/checkout', state: { voucherCode: 'SOOPI10' } }] }, h(Checkout)))));

  assert.match(html, /value="SOOPI10"/);
});

test('checkout auto-previews forwarded voucherCode once after context loads and shows discount or error', async () => {
  const { JSDOM } = await import('jsdom');
  const { act } = await import('react');

  const runCase = async (previewShouldFail) => {
    const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/checkout' });
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevHTMLElement = globalThis.HTMLElement;
    const prevActEnv = globalThis.IS_REACT_ACT_ENVIRONMENT;

    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    let root;
    const previewCalls = [];
    try {
      const { createRoot } = await import('react-dom/client');
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const contextData = {
        addresses: [{
          id: 4, recipientName: 'Nguyễn An', recipientPhone: '0900000000',
          province: 'Hồ Chí Minh', district: 'Quận 1', ward: 'Phường 1',
          streetAddress: '1 Đường A', isDefault: true,
        }],
        items: [{
          productId: 1, variantId: 2, productName: 'CPU', variantName: 'Tray', sku: 'CPU-1',
          listPrice: 1200000, unitPrice: 1000000, quantity: 2, lineSubtotal: 2000000,
        }],
        subtotal: 2000000, shippingFee: 0, finalTotal: 2000000,
      };
      client.setQueryData(['checkout-context', 12], contextData);

      api.defaults.adapter = async config => {
        requests.push(config);
        if (config.url === '/checkout/context') {
          return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: contextData } };
        }
        if (config.url === '/checkout/preview') {
          previewCalls.push(JSON.parse(config.data));
          if (previewShouldFail) {
            const err = new Error('Invalid voucher');
            err.isAxiosError = true;
            err.response = {
              status: 409,
              data: { error: { code: 'CHECKOUT_VOUCHER_INVALID', message: 'Voucher không áp dụng cho danh mục này.' } },
            };
            throw err;
          }
          return {
            config,
            status: 200,
            statusText: 'OK',
            headers: {},
            data: {
              success: true,
              data: { subtotal: 2000000, voucherDiscount: 200000, shippingFee: 0, finalTotal: 1800000 },
            },
          };
        }
        return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
      };

      const auth = {
        isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: false, role: 'CUSTOMER', currentUserId: 12,
        profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'token',
      };

      root = createRoot(dom.window.document.getElementById('root'));
      await act(async () => {
        root.render(h(AuthContext.Provider, { value: auth },
          h(QueryClientProvider, { client },
            h(MemoryRouter, { initialEntries: [{ pathname: '/checkout', state: { voucherCode: 'SOOPI10' } }] },
              h(Checkout),
              h(ToastViewport)))));
      });
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 50));
      });

      assert.deepEqual(previewCalls, [{ voucherCode: 'SOOPI10' }]);
      const text = dom.window.document.body.textContent ?? '';
      if (previewShouldFail) {
        assert.match(text, /Voucher không áp dụng cho danh mục này\./);
        assert.match(text, /2\.000\.000 ₫/);
      } else {
        assert.doesNotMatch(text, /Đã cập nhật voucher\./);
        assert.match(text, /-200\.000 ₫/);
        assert.match(text, /1\.800\.000 ₫/);
      }
    } finally {
      if (root) {
        await act(async () => { root.unmount(); });
      }
      clearToasts();
      dom.window.close();
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.HTMLElement = prevHTMLElement;
      globalThis.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    }
  };

  await runCase(false);
  await runCase(true);
});

test('checkout shows voucher updated toast when user clicks Apply button and omits it on preview error', async () => {
  const { JSDOM } = await import('jsdom');
  const { act } = await import('react');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/checkout' });
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevHTMLElement = globalThis.HTMLElement;
  const prevActEnv = globalThis.IS_REACT_ACT_ENVIRONMENT;

  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  let root;
  let previewShouldFail = false;
  try {
    const { createRoot } = await import('react-dom/client');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const contextData = {
      addresses: [{
        id: 4, recipientName: 'Nguyễn An', recipientPhone: '0900000000',
        province: 'Hồ Chí Minh', district: 'Quận 1', ward: 'Phường 1',
        streetAddress: '1 Đường A', isDefault: true,
      }],
      items: [{
        productId: 1, variantId: 2, productName: 'CPU', variantName: 'Tray', sku: 'CPU-1',
        listPrice: 1200000, unitPrice: 1000000, quantity: 2, lineSubtotal: 2000000,
      }],
      subtotal: 2000000, shippingFee: 0, finalTotal: 2000000,
    };
    client.setQueryData(['checkout-context', 12], contextData);

    api.defaults.adapter = async config => {
      requests.push(config);
      if (config.url === '/checkout/context') {
        return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: contextData } };
      }
      if (config.url === '/checkout/preview') {
        if (previewShouldFail) {
          const err = new Error('Invalid voucher');
          err.isAxiosError = true;
          err.response = {
            status: 409,
            data: { error: { code: 'CHECKOUT_VOUCHER_INVALID', message: 'Mã voucher không hợp lệ.' } },
          };
          throw err;
        }
        return {
          config,
          status: 200,
          statusText: 'OK',
          headers: {},
          data: {
            success: true,
            data: { subtotal: 2000000, voucherDiscount: 200000, shippingFee: 0, finalTotal: 1800000 },
          },
        };
      }
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
    };

    const auth = {
      isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: false, role: 'CUSTOMER', currentUserId: 12,
      profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'token',
    };

    root = createRoot(dom.window.document.getElementById('root'));
    await act(async () => {
      root.render(h(AuthContext.Provider, { value: auth },
        h(QueryClientProvider, { client },
          h(MemoryRouter, { initialEntries: ['/checkout'] },
            h(Checkout),
            h(ToastViewport)))));
    });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });

    const input = dom.window.document.getElementById('voucher-code');
    const applyBtn = Array.from(dom.window.document.querySelectorAll('button'))
      .find(b => b.textContent?.trim() === 'Áp dụng');
    assert.ok(input && applyBtn);

    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    await act(async () => {
      setter.call(input, 'SOOPI10');
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await act(async () => { applyBtn.click(); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 35)); });

    let text = dom.window.document.body.textContent ?? '';
    assert.match(text, /Đã cập nhật voucher\./);
    assert.match(text, /-200\.000 ₫/);
    assert.match(text, /1\.800\.000 ₫/);

    await act(async () => { clearToasts(); });
    previewShouldFail = true;
    await act(async () => {
      setter.call(input, 'BADCODE');
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await act(async () => { applyBtn.click(); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 35)); });

    text = dom.window.document.body.textContent ?? '';
    assert.doesNotMatch(text, /Đã cập nhật voucher\./);
    assert.match(text, /Mã voucher không hợp lệ\./);
  } finally {
    if (root) {
      await act(async () => { root.unmount(); });
    }
    clearToasts();
    dom.window.close();
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.HTMLElement = prevHTMLElement;
    globalThis.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
  }
});

test('submitting checkout order invalidates cart cache and shows order confirmation', async () => {
  const { JSDOM } = await import('jsdom');
  const { act } = await import('react');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/checkout' });
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevHTMLElement = globalThis.HTMLElement;
  const prevActEnv = globalThis.IS_REACT_ACT_ENVIRONMENT;

  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  let root;
  try {
    const { createRoot } = await import('react-dom/client');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const contextData = {
      addresses: [{
        id: 4, recipientName: 'Nguyễn An', recipientPhone: '0900000000',
        province: 'Hồ Chí Minh', district: 'Quận 1', ward: 'Phường 1',
        streetAddress: '1 Đường A', isDefault: true,
      }],
      items: [{
        productId: 1, variantId: 2, productName: 'CPU', variantName: 'Tray', sku: 'CPU-1',
        listPrice: 1200000, unitPrice: 1000000, quantity: 2, lineSubtotal: 2000000,
      }],
      subtotal: 2000000, shippingFee: 0, finalTotal: 2000000,
    };
    client.setQueryData(['checkout-context', 12], contextData);
    client.setQueryData(['cart', 12], {
      items: [{ id: 1, variantId: 2, quantity: 2 }],
      totalItems: 2,
    });

    api.defaults.adapter = async config => {
      requests.push(config);
      if (config.url === '/checkout/context') {
        return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: contextData } };
      }
      if (config.url === '/checkout/orders') {
        return {
          config,
          status: 200,
          statusText: 'OK',
          headers: {},
          data: {
            success: true,
            data: {
              order: {
                id: 8, orderCode: 'ORD-8', status: 'PENDING', paymentStatus: 'UNPAID', finalTotal: 2000000,
              },
              paymentAttempt: {
                paymentId: 9, transactionRef: 'txn', provider: 'COD', status: 'PENDING', redirectUrl: null,
              },
            },
          },
        };
      }
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
    };

    const auth = {
      isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: false, currentUserId: 12,
      profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'token',
    };

    root = createRoot(dom.window.document.getElementById('root'));
    await act(async () => {
      root.render(h(AuthContext.Provider, { value: auth },
        h(QueryClientProvider, { client },
          h(MemoryRouter, null, h(Checkout)))));
    });

    const form = dom.window.document.querySelector('form');
    assert.ok(form);
    await act(async () => {
      form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(resolve => setTimeout(resolve, 25));
    });

    assert.match(dom.window.document.body.textContent ?? '', /Đã tạo đơn hàng ORD-8/);
    assert.equal(client.getQueryState(['cart', 12])?.isInvalidated, true);
  } finally {
    if (root) {
      await act(async () => { root.unmount(); });
    }
    dom.window.close();
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.HTMLElement = prevHTMLElement;
    globalThis.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
  }
});

test('checkout reuses Idempotency-Key on identical retry and rotates it after payload edits', async () => {
  const { JSDOM } = await import('jsdom');
  const { act } = await import('react');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/checkout' });
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevHTMLElement = globalThis.HTMLElement;
  const prevActEnv = globalThis.IS_REACT_ACT_ENVIRONMENT;

  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  let root;
  try {
    const { createRoot } = await import('react-dom/client');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const contextData = {
      addresses: [{
        id: 4, recipientName: 'Nguyễn An', recipientPhone: '0900000000',
        province: 'Hồ Chí Minh', district: 'Quận 1', ward: 'Phường 1',
        streetAddress: '1 Đường A', isDefault: true,
      }],
      items: [{
        productId: 1, variantId: 2, productName: 'CPU', variantName: 'Tray', sku: 'CPU-1',
        listPrice: 1200000, unitPrice: 1000000, quantity: 1, lineSubtotal: 1000000,
      }],
      subtotal: 1000000,
    };
    client.setQueryData(['checkout-context', 12], contextData);

    const submittedKeys = [];
    api.defaults.adapter = async config => {
      requests.push(config);
      if (config.url === '/checkout/context') {
        return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: contextData } };
      }
      if (config.url === '/checkout/orders') {
        submittedKeys.push(config.headers.get('Idempotency-Key'));
        const err = new Error('Simulated failure');
        err.isAxiosError = true;
        err.response = { status: 503, data: { error: { code: 'PAYMENT_PROVIDER_UNAVAILABLE', message: 'Gateway down' } } };
        throw err;
      }
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
    };

    const auth = {
      isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: false, role: 'CUSTOMER', currentUserId: 12,
      profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'token',
    };

    root = createRoot(dom.window.document.getElementById('root'));
    await act(async () => {
      root.render(h(AuthContext.Provider, { value: auth },
        h(QueryClientProvider, { client },
          h(MemoryRouter, null, h(Checkout)))));
    });

    const submitForm = async () => {
      const form = dom.window.document.querySelector('form');
      assert.ok(form);
      await act(async () => {
        form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
        await new Promise(resolve => setTimeout(resolve, 25));
      });
    };

    await submitForm();
    await submitForm();
    assert.equal(submittedKeys.length, 2);
    assert.equal(submittedKeys[0], submittedKeys[1]);

    const sandboxRadio = dom.window.document.querySelector('input[type="radio"][value="SANDBOX"]');
    assert.ok(sandboxRadio);
    await act(async () => { sandboxRadio.click(); });
    await submitForm();

    assert.equal(submittedKeys.length, 3);
    assert.notEqual(submittedKeys[2], submittedKeys[1]);
  } finally {
    if (root) {
      await act(async () => { root.unmount(); });
    }
    dom.window.close();
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.HTMLElement = prevHTMLElement;
    globalThis.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
  }
});

test('checkout blocks non-customer accounts without calling /checkout/context', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const auth = {
    isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: true, role: 'ADMIN', currentUserId: 1,
    profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'token',
  };
  const html = renderToString(h(AuthContext.Provider, { value: auth },
    h(QueryClientProvider, { client },
      h(MemoryRouter, null, h(Checkout)))));

  assert.match(html, /Chỉ tài khoản khách hàng \(Customer\) mới có thể thực hiện thanh toán/);
  assert.equal(requests.length, 0);
});

test('mock payment failure offers retry and switch to COD smoothly', async () => {
  const { JSDOM } = await import('jsdom');
  const { act } = await import('react');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/checkout' });
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevHTMLElement = globalThis.HTMLElement;
  const prevActEnv = globalThis.IS_REACT_ACT_ENVIRONMENT;

  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  let root;
  try {
    const { createRoot } = await import('react-dom/client');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const contextData = {
      addresses: [{
        id: 4, recipientName: 'Nguyễn An', recipientPhone: '0900000000',
        province: 'Hồ Chí Minh', district: 'Quận 1', ward: 'Phường 1',
        streetAddress: '1 Đường A', isDefault: true,
      }],
      items: [{
        productId: 1, variantId: 2, productName: 'CPU', variantName: 'Tray', sku: 'CPU-1',
        listPrice: 1200000, unitPrice: 1000000, quantity: 1, lineSubtotal: 1000000,
      }],
      subtotal: 1000000,
    };
    client.setQueryData(['checkout-context', 12], contextData);

    let attemptCounter = 9;
    api.defaults.adapter = async config => {
      requests.push(config);
      if (config.url === '/checkout/context') {
        return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: contextData } };
      }
      if (config.url === '/checkout/orders') {
        return {
          config,
          status: 200,
          statusText: 'OK',
          headers: {},
          data: {
            success: true,
            data: {
              order: {
                id: 8, orderCode: 'ORD-8', status: 'PENDING', paymentStatus: 'UNPAID', finalTotal: 1000000,
              },
              paymentAttempt: {
                paymentId: 9, transactionRef: 'txn-9', provider: 'MOCK_GATEWAY', status: 'PENDING', redirectUrl: null,
              },
            },
          },
        };
      }
      if (config.url === '/orders/8/payments') {
        attemptCounter += 1;
        const body = JSON.parse(config.data);
        const provider = body.provider === 'COD' ? 'COD' : 'MOCK_GATEWAY';
        return {
          config,
          status: 200,
          statusText: 'OK',
          headers: {},
          data: {
            success: true,
            data: {
              paymentId: attemptCounter,
              transactionRef: `txn-${attemptCounter}`,
              provider,
              status: 'PENDING',
              redirectUrl: null,
            },
          },
        };
      }
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
    };

    const auth = {
      isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: false, role: 'CUSTOMER', currentUserId: 12,
      profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'token',
    };

    root = createRoot(dom.window.document.getElementById('root'));
    await act(async () => {
      root.render(h(AuthContext.Provider, { value: auth },
        h(QueryClientProvider, { client },
          h(MemoryRouter, null, h(Checkout)))));
    });

    const clickButton = async label => {
      const btn = Array.from(dom.window.document.querySelectorAll('button'))
        .find(b => b.textContent?.includes(label));
      assert.ok(btn, `Expected button containing: ${label}`);
      await act(async () => {
        btn.click();
        await new Promise(resolve => setTimeout(resolve, 25));
      });
    };

    const form = dom.window.document.querySelector('form');
    await act(async () => {
      form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(resolve => setTimeout(resolve, 25));
    });
    assert.match(dom.window.document.body.textContent ?? '', /Mô phỏng thanh toán thất bại/);

    await clickButton('Mô phỏng thanh toán thất bại');
    assert.match(dom.window.document.body.textContent ?? '', /Thử lại thanh toán/);
    assert.match(dom.window.document.body.textContent ?? '', /Chuyển sang thanh toán khi nhận hàng \(COD\)/);

    await clickButton('Thử lại thanh toán');
    assert.match(dom.window.document.body.textContent ?? '', /Mô phỏng thanh toán thành công/);

    await clickButton('Mô phỏng thanh toán thất bại');
    await clickButton('Chuyển sang thanh toán khi nhận hàng (COD)');
    assert.match(dom.window.document.body.textContent ?? '', /Đơn hàng COD đã được ghi nhận/);
  } finally {
    if (root) {
      await act(async () => { root.unmount(); });
    }
    dom.window.close();
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.HTMLElement = prevHTMLElement;
    globalThis.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
  }
});
