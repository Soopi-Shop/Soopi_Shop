import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let dom, server, createRoot, root, api, PaymentResult, AuthContext, checkoutLib, requests;

const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); }); };

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/payment/result' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  ({ createRoot } = await import('react-dom/client'));

  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  checkoutLib = await server.ssrLoadModule('/src/lib/checkout.ts');
  ({ PaymentResult } = await server.ssrLoadModule('/src/pages/PaymentResult.tsx'));
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
});

after(async () => {
  await server?.close();
  dom?.window.close();
});

beforeEach(() => {
  requests = [];
  root = createRoot(dom.window.document.getElementById('root'));
});

afterEach(async () => {
  if (root) {
    await act(async () => { root.unmount(); });
  }
});

const customerAuth = {
  isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: false, role: 'CUSTOMER', currentUserId: 12,
  profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'token-12',
};

test('PaymentResult displays PAID confirmation when VNPay return succeeds', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.defaults.adapter = async config => {
    requests.push(config);
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: {
        success: true,
        data: {
          id: 44, orderCode: 'ORD-44', status: 'PENDING', paymentMethod: 'SANDBOX',
          paymentStatus: 'PAID', finalTotal: 1500000,
        },
      },
    };
  };

  await act(async () => {
    root.render(h(AuthContext.Provider, { value: customerAuth },
      h(QueryClientProvider, { client },
        h(MemoryRouter, { initialEntries: ['/payment/result?orderId=44&paymentStatus=PAID&gatewayResponseCode=00'] },
          h(Routes, null, h(Route, { path: '/payment/result', element: h(PaymentResult) }))))));
  });
  await settle();

  const text = dom.window.document.body.textContent ?? '';
  assert.match(text, /ORD-44/);
  assert.match(text, /Thanh toán thành công/);
  assert.match(text, /Mã 00/);
  assert.doesNotMatch(text, /Chuyển sang thanh toán khi nhận hàng/);
  assert.equal(requests[0].url, '/orders/44');
});

test('PaymentResult lets customer retry payment with Mock fallback or switch to COD on failure', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let orderState = {
    id: 45, orderCode: 'ORD-45', status: 'PENDING', paymentMethod: 'SANDBOX',
    paymentStatus: 'FAILED', finalTotal: 2500000,
  };
  api.defaults.adapter = async config => {
    requests.push(config);
    if (config.url === '/orders/45') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: orderState } };
    }
    if (config.url === '/orders/45/payments') {
      const body = JSON.parse(config.data);
      if (body.provider === 'VNPAY_SANDBOX') {
        orderState = { ...orderState, paymentMethod: 'MOCK', paymentStatus: 'UNPAID' };
        return {
          config,
          status: 200,
          statusText: 'OK',
          headers: {},
          data: {
            success: true,
            data: { paymentId: 88, transactionRef: 'mock-88', provider: 'MOCK_GATEWAY', status: 'PENDING', redirectUrl: null },
          },
        };
      }
      orderState = { ...orderState, paymentMethod: 'COD', paymentStatus: 'UNPAID' };
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: {
          success: true,
          data: { paymentId: 89, transactionRef: 'cod-89', provider: 'COD', status: 'PENDING', redirectUrl: null },
        },
      };
    }
    if (config.url === '/payments/88/mock-result') {
      orderState = { ...orderState, paymentStatus: 'PAID' };
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: null } };
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
  };

  await act(async () => {
    root.render(h(AuthContext.Provider, { value: customerAuth },
      h(QueryClientProvider, { client },
        h(MemoryRouter, { initialEntries: ['/payment/result?orderId=45&paymentStatus=FAILED&gatewayResponseCode=24'] },
          h(Routes, null, h(Route, { path: '/payment/result', element: h(PaymentResult) }))))));
  });
  await settle();

  const initialText = dom.window.document.body.textContent ?? '';
  assert.match(initialText, /ORD-45/);
  assert.match(initialText, /Mã 24/);
  assert.match(initialText, /Thử lại thanh toán Sandbox/);
  assert.match(initialText, /Chuyển sang thanh toán khi nhận hàng \(COD\)/);

  const retryBtn = Array.from(dom.window.document.querySelectorAll('button'))
    .find(b => b.textContent?.includes('Thử lại thanh toán Sandbox'));
  assert.ok(retryBtn);
  await act(async () => { retryBtn.click(); });
  await settle();

  assert.match(dom.window.document.body.textContent ?? '', /Mô phỏng thanh toán thành công/);

  const mockSuccessBtn = Array.from(dom.window.document.querySelectorAll('button'))
    .find(b => b.textContent?.includes('Mô phỏng thanh toán thành công'));
  assert.ok(mockSuccessBtn);
  await act(async () => { mockSuccessBtn.click(); });
  await settle();

  assert.match(dom.window.document.body.textContent ?? '', /Thanh toán thành công/);
  assert.equal(typeof checkoutLib.createSandboxPaymentAttempt, 'function');
});
