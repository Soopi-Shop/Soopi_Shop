import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let dom, server, createRoot, root, api, AuthContext, CustomerOrders, AdminOrders, ordersLib, requests;

const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); }); };

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/orders' });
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
  ordersLib = await server.ssrLoadModule('/src/lib/orders.ts');
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
  ({ CustomerOrders } = await server.ssrLoadModule('/src/pages/CustomerOrders.tsx'));
  ({ AdminOrders } = await server.ssrLoadModule('/src/pages/AdminOrders.tsx'));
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

const sampleDetail = (id, code, status, paymentStatus = 'UNPAID') => ({
  id,
  orderCode: code,
  status,
  paymentMethod: 'COD',
  paymentStatus,
  recipientName: 'Nguyễn Văn A',
  recipientPhone: '0900000000',
  shippingAddress: '1 Đường A, Q1, HCM',
  note: 'Giao giờ hành chính',
  subtotal: 6500000,
  voucherDiscount: 0,
  shippingFee: 0,
  finalTotal: 6500000,
  cancelReason: status === 'CANCELLED' ? 'Đổi ý' : null,
  createdAt: '2026-12-16T01:00:00Z',
  updatedAt: '2026-12-16T01:05:00Z',
  items: [{
    id: 1, productId: 5, variantId: 10, productName: 'Ryzen 7', variantName: 'Box',
    sku: 'SKU-R7', listPrice: 7000000, unitPrice: 6500000, quantity: 1, lineSubtotal: 6500000,
  }],
  statusHistory: [{
    fromStatus: null, toStatus: status, changedBy: 'Nguyễn Văn A', note: 'Đặt hàng', changedAt: '2026-12-16T01:00:00Z',
  }],
});

test('CustomerOrders allows cancelling PENDING order and locks cancel on CONFIRMED order', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let pendingDetail = sampleDetail(1, 'ORD-PENDING', 'PENDING', 'UNPAID');
  const confirmedDetail = sampleDetail(2, 'ORD-CONFIRMED', 'CONFIRMED', 'UNPAID');

  api.defaults.adapter = async config => {
    requests.push(config);
    if (config.url === '/orders') {
      return {
        config, status: 200, statusText: 'OK', headers: {},
        data: {
          success: true,
          data: {
            items: [
              { id: 1, orderCode: 'ORD-PENDING', status: pendingDetail.status, paymentMethod: 'COD', paymentStatus: pendingDetail.paymentStatus, finalTotal: 6500000, createdAt: '2026-12-16T01:00:00Z', updatedAt: '2026-12-16T01:00:00Z' },
              { id: 2, orderCode: 'ORD-CONFIRMED', status: 'CONFIRMED', paymentMethod: 'COD', paymentStatus: 'UNPAID', finalTotal: 6500000, createdAt: '2026-12-16T01:00:00Z', updatedAt: '2026-12-16T01:00:00Z' },
            ],
            page: 0, size: 10, totalElements: 2, totalPages: 1,
          },
        },
      };
    }
    if (config.url === '/orders/1') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: pendingDetail } };
    }
    if (config.url === '/orders/2') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: confirmedDetail } };
    }
    if (config.url === '/orders/1/cancel') {
      pendingDetail = sampleDetail(1, 'ORD-PENDING', 'CANCELLED', 'FAILED');
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: pendingDetail } };
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
  };

  const auth = {
    isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: false, role: 'CUSTOMER', currentUserId: 12,
    profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'cust-token',
  };

  await act(async () => {
    root.render(h(AuthContext.Provider, { value: auth },
      h(QueryClientProvider, { client },
        h(MemoryRouter, null, h(CustomerOrders)))));
  });
  await settle();

  const clickButton = async text => {
    const btn = Array.from(dom.window.document.querySelectorAll('button'))
      .find(b => b.textContent?.includes(text));
    assert.ok(btn, `Expected button containing "${text}"`);
    await act(async () => { btn.click(); });
    await settle();
  };

  // Select CONFIRMED order -> self-cancel is locked
  await clickButton('ORD-CONFIRMED');
  const confirmedText = dom.window.document.body.textContent ?? '';
  assert.match(confirmedText, /Ryzen 7/);
  assert.match(confirmedText, /khóa tính năng tự hủy/);

  // Select PENDING order -> cancel with preset reason
  await clickButton('ORD-PENDING');
  await clickButton('Hủy đơn hàng');
  await clickButton('Đặt nhầm số lượng');
  const form = dom.window.document.querySelector('form');
  assert.ok(form);
  await act(async () => {
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  });
  await settle();

  assert.match(dom.window.document.body.textContent ?? '', /Đã hủy đơn hàng ORD-PENDING/);
  assert.ok(requests.some(r => r.url === '/orders/1/cancel' && JSON.parse(r.data).reason === 'Đặt nhầm số lượng'));
});

test('AdminOrders advances order through State Machine and locks COMPLETED orders', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let order1 = sampleDetail(10, 'ORD-ADMIN-1', 'PENDING', 'UNPAID');
  const completedOrder = sampleDetail(11, 'ORD-DONE', 'COMPLETED', 'PAID');

  api.defaults.adapter = async config => {
    requests.push(config);
    if (config.url === '/admin/orders') {
      return {
        config, status: 200, statusText: 'OK', headers: {},
        data: {
          success: true,
          data: {
            items: [
              { id: 10, orderCode: 'ORD-ADMIN-1', status: order1.status, paymentMethod: 'COD', paymentStatus: order1.paymentStatus, recipientName: 'Nguyễn Văn A', recipientPhone: '0900000000', finalTotal: 6500000, createdAt: '2026-12-16T01:00:00Z', updatedAt: '2026-12-16T01:00:00Z' },
              { id: 11, orderCode: 'ORD-DONE', status: 'COMPLETED', paymentMethod: 'COD', paymentStatus: 'PAID', recipientName: 'Trần B', recipientPhone: '0911111111', finalTotal: 6500000, createdAt: '2026-12-16T01:00:00Z', updatedAt: '2026-12-16T01:00:00Z' },
            ],
            page: 0, size: 20, totalElements: 2, totalPages: 1,
          },
        },
      };
    }
    if (config.url === '/admin/orders/10') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: order1 } };
    }
    if (config.url === '/admin/orders/11') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: completedOrder } };
    }
    if (config.url === '/admin/orders/10/status') {
      const body = JSON.parse(config.data);
      order1 = sampleDetail(10, 'ORD-ADMIN-1', body.status, 'UNPAID');
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: order1 } };
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
  };

  const auth = {
    isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: false, isStaff: true, role: 'STAFF', currentUserId: 3,
    profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'staff-token',
  };

  await act(async () => {
    root.render(h(AuthContext.Provider, { value: auth },
      h(QueryClientProvider, { client },
        h(MemoryRouter, null, h(AdminOrders)))));
  });
  await settle();

  const clickButton = async text => {
    const btn = Array.from(dom.window.document.querySelectorAll('button'))
      .find(b => b.textContent?.includes(text));
    assert.ok(btn, `Expected button containing "${text}"`);
    await act(async () => { btn.click(); });
    await settle();
  };

  await clickButton('ORD-ADMIN-1');
  await clickButton('Xác nhận đơn hàng');
  assert.match(dom.window.document.body.textContent ?? '', /Đã cập nhật đơn ORD-ADMIN-1 sang trạng thái Đã xác nhận/);
  assert.ok(requests.some(r => r.url === '/admin/orders/10/status' && JSON.parse(r.data).status === 'CONFIRMED'));

  await clickButton('ORD-DONE');
  const doneText = dom.window.document.body.textContent ?? '';
  assert.match(doneText, /trạng thái kết thúc/);
  assert.equal(typeof ordersLib.transitionOrderStatus, 'function');
});

test('AdminOrders steps back from empty last page after shrinking and invalidates inventory-transactions', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['inventory-transactions'], { items: [] });

  let shrunk = false;
  api.defaults.adapter = async config => {
    requests.push(config);
    if (config.url === '/admin/orders') {
      const page = Number(config.params?.page ?? 0);
      if (shrunk) {
        return {
          config, status: 200, statusText: 'OK', headers: {},
          data: {
            success: true,
            data: {
              items: page === 0 ? [{ id: 20, orderCode: 'ORD-PAGE-1', status: 'PENDING', paymentMethod: 'COD', paymentStatus: 'UNPAID', recipientName: 'A', recipientPhone: '0900', finalTotal: 100000, createdAt: '2026-12-16T01:00:00Z', updatedAt: '2026-12-16T01:00:00Z' }] : [],
              page, size: 20, totalElements: 1, totalPages: 1,
            },
          },
        };
      }
      return {
        config, status: 200, statusText: 'OK', headers: {},
        data: {
          success: true,
          data: {
            items: [
              { id: page === 0 ? 20 : 21, orderCode: page === 0 ? 'ORD-PAGE-1' : 'ORD-PAGE-2', status: 'PENDING', paymentMethod: 'COD', paymentStatus: 'UNPAID', recipientName: 'A', recipientPhone: '0900', finalTotal: 100000, createdAt: '2026-12-16T01:00:00Z', updatedAt: '2026-12-16T01:00:00Z' },
            ],
            page, size: 20, totalElements: 2, totalPages: 2,
          },
        },
      };
    }
    if (config.url === '/admin/orders/21') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: sampleDetail(21, 'ORD-PAGE-2', 'PENDING') } };
    }
    if (config.url === '/admin/orders/21/status') {
      shrunk = true;
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: sampleDetail(21, 'ORD-PAGE-2', 'CONFIRMED') } };
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
  };

  const auth = {
    isConfigured: true, isLoaded: true, isSignedIn: true, isAdmin: true, role: 'ADMIN', currentUserId: 1,
    profileError: null, retryProfile: () => {}, isRetryingProfile: false, getToken: async () => 'admin-token',
  };

  await act(async () => {
    root.render(h(AuthContext.Provider, { value: auth },
      h(QueryClientProvider, { client },
        h(MemoryRouter, null, h(AdminOrders)))));
  });
  await settle();

  const clickButton = async text => {
    const btn = Array.from(dom.window.document.querySelectorAll('button'))
      .find(b => b.textContent?.includes(text));
    assert.ok(btn, `Expected button containing "${text}"`);
    await act(async () => { btn.click(); });
    await settle();
  };

  await clickButton('Trang sau');
  await clickButton('ORD-PAGE-2');
  await clickButton('Xác nhận đơn hàng');
  await settle();

  assert.match(dom.window.document.body.textContent ?? '', /ORD-PAGE-1/);
  assert.equal(client.getQueryState(['inventory-transactions'])?.isInvalidated, true);
});
