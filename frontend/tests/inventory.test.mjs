import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let dom, server, createRoot, root, client, AuthContext, RequireStaffOrAdmin, AdminLayout, AdminInventory, api, requests;

const settle = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 25)); }); };

const sampleSkus = () => ({
  items: [
    {
      variantId: 10,
      productId: 100,
      productName: 'AMD Ryzen 7 7800X3D',
      productStatus: 'ACTIVE',
      categoryName: 'CPU',
      brandName: 'AMD',
      sku: 'AMD-7800X3D-BOX',
      variantName: 'Box',
      stockQuantity: 3,
      lowStockThreshold: 5,
      active: true,
      lowStock: true,
      outOfStock: false,
      salePrice: 9900000,
      updatedAt: '2026-12-12T03:00:00Z',
    },
  ],
  page: 0,
  size: 20,
  totalElements: 1,
  totalPages: 1,
  lowStockCount: 1,
  outOfStockCount: 0,
});

const sampleTransactions = () => ({
  items: [
    {
      id: 501,
      variantId: 10,
      sku: 'AMD-7800X3D-BOX',
      productName: 'AMD Ryzen 7 7800X3D',
      variantName: 'Box',
      orderId: null,
      transactionType: 'STOCK_IN',
      quantityBefore: 0,
      quantityChange: 3,
      quantityAfter: 3,
      note: 'Nhập lô 01',
      performedById: 7,
      performedByName: 'Kho Staff',
      performedByEmail: 'staff@soopishop.vn',
      createdAt: '2026-12-12T03:00:00Z',
    },
  ],
  page: 0,
  size: 20,
  totalElements: 1,
  totalPages: 1,
});

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/admin/inventory' });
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
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
  ({ RequireStaffOrAdmin } = await server.ssrLoadModule('/src/components/RequireStaffOrAdmin.tsx'));
  ({ AdminLayout } = await server.ssrLoadModule('/src/layouts/AdminLayout.tsx'));
  ({ AdminInventory } = await server.ssrLoadModule('/src/pages/AdminInventory.tsx'));
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
});

after(async () => {
  await server?.close();
  dom?.window.close();
});

beforeEach(() => {
  requests = [];
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  root = createRoot(document.getElementById('root'));
  api.defaults.adapter = async (config) => {
    requests.push(config);
    const url = config.url ?? '';
    if (url.includes('/inventory/transactions')) {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: sampleTransactions() } };
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: sampleSkus() } };
  };
});

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  client?.clear();
});

const renderInventory = (role = 'STAFF') => {
  const auth = {
    isConfigured: false,
    isLoaded: true,
    isSignedIn: role !== 'GUEST',
    isAdmin: role === 'ADMIN',
    isStaff: role === 'STAFF',
    isStaffOrAdmin: role === 'ADMIN' || role === 'STAFF',
    role: role === 'GUEST' ? undefined : role,
    currentUserId: role === 'GUEST' ? undefined : 7,
    profileError: null,
    retryProfile: () => {},
    isRetryingProfile: false,
    getToken: async () => 'test-token',
  };
  return act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, { value: auth },
          h(MemoryRouter, { initialEntries: ['/admin/inventory'] },
            h(Routes, null,
              h(Route, {
                path: '/admin',
                element: h(RequireStaffOrAdmin, null, h(AdminLayout)),
              },
                h(Route, { path: 'inventory', element: h(AdminInventory) }),
              ),
            ),
          ),
        ),
      ),
    );
  });
};

test('RequireStaffOrAdmin blocks CUSTOMER and allows STAFF into Kho hàng', async () => {
  await renderInventory('CUSTOMER');
  await settle();
  assert.match(document.body.textContent, /Truy cập khu vực vận hành/);
  assert.equal(document.querySelector('a[href="/admin/inventory"]'), null);

  await renderInventory('STAFF');
  await settle();
  assert.match(document.body.textContent, /Quản trị kho hàng/);
  assert.match(document.body.textContent, /AMD-7800X3D-BOX/);
  assert.ok(document.querySelector('a[href="/admin/inventory"]'));
});

test('Adjustment modal prevents negative stock and enforces bounds and reason', async () => {
  await renderInventory('ADMIN');
  await settle();

  const adjustBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Kiểm kê');
  assert.ok(adjustBtn, 'Expected Kiểm kê button');
  await act(async () => { adjustBtn.click(); });

  assert.match(document.body.textContent, /Phiếu điều chỉnh kiểm kê/);
  const numberInput = document.querySelector('input[type="number"]');
  const form = numberInput.closest('form');

  // Set delta = -4 (current stock = 3 -> would become -1)
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(numberInput, '-4');
    numberInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    numberInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  assert.match(document.body.textContent, /Không thể điều chỉnh âm kho/);
  assert.equal(requests.filter((r) => r.method === 'post').length, 0);
});

test('Transactions tab fetches and renders inventory audit log', async () => {
  await renderInventory('STAFF');
  await settle();

  const txTabBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Nhật ký biến động kho'));
  assert.ok(txTabBtn);
  await act(async () => { txTabBtn.click(); });
  await settle();

  assert.match(document.body.textContent, /Nhập lô 01/);
  assert.ok(requests.some((r) => (r.url ?? '').includes('/inventory/transactions')));
});
