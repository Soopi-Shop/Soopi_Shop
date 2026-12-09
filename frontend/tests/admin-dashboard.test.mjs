import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError } from 'axios';

let dom, server, createRoot, root, client, dashLib, AuthContext, RequireStaffOrAdmin, AdminLayout, AdminDashboard, api, requests;

const settle = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 25)); }); };

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/admin/dashboard' });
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
  dashLib = await server.ssrLoadModule('/src/lib/dashboard.ts');
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
  ({ RequireStaffOrAdmin } = await server.ssrLoadModule('/src/components/RequireStaffOrAdmin.tsx'));
  ({ AdminLayout } = await server.ssrLoadModule('/src/layouts/AdminLayout.tsx'));
  ({ AdminDashboard } = await server.ssrLoadModule('/src/pages/AdminDashboard.tsx'));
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
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: { success: true, data: sampleSummary() },
    };
  };
});

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  client?.clear();
});

const token = async () => 'staff-or-admin-jwt';

const sampleSummary = (overrides = {}) => ({
  totalRevenue: 33280000,
  completedOrders: 2,
  totalOrders: 7,
  averageOrderValue: 16640000,
  ordersByStatus: [
    { status: 'PENDING', count: 1 },
    { status: 'CONFIRMED', count: 1 },
    { status: 'PROCESSING', count: 1 },
    { status: 'SHIPPING', count: 1 },
    { status: 'COMPLETED', count: 2 },
    { status: 'CANCELLED', count: 1 },
  ],
  revenueByDate: [
    { date: '2026-12-01', revenue: 19780000, completedOrders: 1 },
    { date: '2026-12-03', revenue: 13500000, completedOrders: 1 },
  ],
  topSellingProducts: [
    {
      productId: 10, variantId: 100, productName: 'AMD Ryzen 7 7800X3D',
      variantName: 'Box', sku: 'AMD-7800X3D', totalQuantitySold: 2, totalRevenue: 19780000, currentStock: 3,
    },
  ],
  lowStockTotalCount: 2,
  lowStockVariants: [
    {
      variantId: 101, productId: 11, productName: 'RX 7800 XT',
      variantName: 'OC 16GB', sku: 'RX-7800XT-OC', stockQuantity: 0, lowStockThreshold: 5, salePrice: 14500000,
    },
    {
      variantId: 100, productId: 10, productName: 'AMD Ryzen 7 7800X3D',
      variantName: 'Box', sku: 'AMD-7800X3D', stockQuantity: 3, lowStockThreshold: 5, salePrice: 9890000,
    },
  ],
  filter: { from: null, to: null, topLimit: 5, lowStockLimit: 10 },
  readOnly: false,
  ...overrides,
});

async function mount(element, auth = {}, initialEntries = ['/admin/dashboard']) {
  const authValue = {
    isConfigured: true,
    isLoaded: true,
    isSignedIn: false,
    isAdmin: false,
    isStaff: false,
    isStaffOrAdmin: false,
    role: undefined,
    currentUserId: undefined,
    profileError: null,
    retryProfile: () => {},
    isRetryingProfile: false,
    getToken: token,
    ...auth,
  };
  await act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, { value: authValue },
          h(MemoryRouter, { key: initialEntries.join(','), initialEntries }, element))),
    );
  });
  await settle();
}

test('date helpers, validation and fetchDashboardSummary contract params work accurately', async () => {
  const now = new Date('2026-12-06T08:00:00Z');
  assert.deepEqual(dashLib.datePresetRange('all', now), { from: '', to: '' });
  assert.deepEqual(dashLib.datePresetRange('7d', now), { from: '2026-11-30', to: '2026-12-06' });
  assert.deepEqual(dashLib.datePresetRange('30d', now), { from: '2026-11-07', to: '2026-12-06' });

  assert.equal(dashLib.validateDateRange('2026-12-01', '2026-12-06'), null);
  assert.match(dashLib.validateDateRange('2026-12-10', '2026-12-01'), /không được lớn hơn/);
  assert.match(dashLib.validateDateRange('1999-01-01', ''), /2000 đến 2100/);

  await dashLib.fetchDashboardSummary(token, { from: '2026-12-01', to: '2026-12-06', topLimit: 5, lowStockLimit: 10 });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/staff/dashboard/summary');
  assert.equal(requests[0].headers.get('Authorization'), 'Bearer staff-or-admin-jwt');
  assert.deepEqual(requests[0].params, { from: '2026-12-01', to: '2026-12-06', topLimit: 5, lowStockLimit: 10 });

  const forbidden = new AxiosError('err', 'ERR', undefined, undefined, {
    status: 403, statusText: 'Forbidden', headers: {}, config: {},
    data: { success: false, error: { code: 'AUTH_FORBIDDEN', message: 'raw' } },
  });
  assert.match(dashLib.dashboardError(forbidden), /không có quyền xem Dashboard/);
});

test('RequireStaffOrAdmin blocks guest, customer and locked users but allows active staff and admin', async () => {
  const protectedRoute = h(Routes, null,
    h(Route, { path: '/admin/dashboard', element: h(RequireStaffOrAdmin, null, h('div', null, 'Dashboard Content')) }));

  await mount(protectedRoute, { isConfigured: false, isSignedIn: false });
  assert.doesNotMatch(document.body.textContent ?? '', /Dashboard Content/);

  await mount(protectedRoute, { isConfigured: false, isSignedIn: true, role: 'CUSTOMER' });
  assert.doesNotMatch(document.body.textContent ?? '', /Dashboard Content/);

  await mount(protectedRoute, { isConfigured: false, isSignedIn: true, isStaff: false, isStaffOrAdmin: false, role: undefined });
  assert.doesNotMatch(document.body.textContent ?? '', /Dashboard Content/);

  await mount(protectedRoute, { isConfigured: false, isSignedIn: true, isStaff: true, isStaffOrAdmin: true, role: 'STAFF' });
  assert.match(document.body.textContent ?? '', /Dashboard Content/);

  await mount(protectedRoute, { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN' });
  assert.match(document.body.textContent ?? '', /Dashboard Content/);
});

test('renders Admin dashboard with all 6 statuses, revenue, top selling, low stock and admin links', async () => {
  await mount(
    h(Routes, null,
      h(Route, { path: '/admin', element: h(AdminLayout) },
        h(Route, { path: 'dashboard', element: h(AdminDashboard) }))),
    { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
  );

  const text = document.body.textContent ?? '';
  assert.match(text, /33\.280\.000/);
  assert.match(text, /Đơn hoàn tất trong kỳ/);
  assert.match(text, /Tổng đơn phát sinh/);
  assert.match(text, /Theo ngày hoàn tất/);
  assert.match(text, /Lọc theo ngày tạo đơn/);
  assert.doesNotMatch(text, /2 \/ 7/);
  assert.match(text, /Chờ xác nhận/);
  assert.match(text, /Đã xác nhận/);
  assert.match(text, /Đang xử lý/);
  assert.match(text, /Đang giao hàng/);
  assert.match(text, /Hoàn tất/);
  assert.match(text, /Đã hủy/);
  assert.match(text, /AMD Ryzen 7 7800X3D/);
  assert.match(text, /Hết hàng \(0\)/);
  assert.ok(document.querySelector('a[href="/admin/users"]'));
  assert.ok(document.querySelector('a[href="/admin/products/10"]'));
  assert.doesNotMatch(text, /Chế độ chỉ xem \(Staff\)/);
});

test('renders Staff dashboard in strict Read-only mode hiding Admin-only navigation and product edit links', async () => {
  api.defaults.adapter = async (config) => {
    requests.push(config);
    return {
      config, status: 200, statusText: 'OK', headers: {},
      data: { success: true, data: sampleSummary({ readOnly: true }) },
    };
  };

  await mount(
    h(Routes, null,
      h(Route, { path: '/admin', element: h(AdminLayout) },
        h(Route, { path: 'dashboard', element: h(AdminDashboard) }))),
    { isConfigured: false, isSignedIn: true, isAdmin: false, isStaff: true, isStaffOrAdmin: true, role: 'STAFF', currentUserId: 2 },
  );

  const text = document.body.textContent ?? '';
  assert.match(text, /Chế độ chỉ xem \(Staff\)/);
  assert.match(text, /33\.280\.000/);
  assert.ok(document.querySelector('a[href="/admin/dashboard"]'));
  assert.ok(document.querySelector('a[href="/admin/orders"]'));
  assert.equal(document.querySelector('a[href="/admin/users"]'), null);
  assert.equal(document.querySelector('a[href="/admin/products"]'), null);
  assert.equal(document.querySelector('a[href="/admin/products/10"]'), null);
});

test('preset filter refetches with date params and reversed custom range is blocked client-side', async () => {
  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
  );
  assert.equal(requests.length, 1);

  const btn7d = [...document.querySelectorAll('button')].find((b) => b.textContent === '7 ngày gần nhất');
  assert.ok(btn7d);
  await act(async () => { btn7d.click(); });
  await settle();
  assert.equal(requests.length, 2);
  assert.ok(requests[1].params.from && requests[1].params.to);

  const fromInput = document.querySelector('input[aria-label="Từ ngày"]');
  const toInput = document.querySelector('input[aria-label="Đến ngày"]');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(fromInput, '2026-12-10');
    fromInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    setter.call(toInput, '2026-12-01');
    toInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  const submitBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Áp dụng');
  await act(async () => { submitBtn.click(); });
  await settle();

  assert.equal(requests.length, 2);
  assert.match(document.body.textContent ?? '', /Ngày bắt đầu không được lớn hơn ngày kết thúc/);
});

test('isolates dashboard cache across different user sessions', async () => {
  api.defaults.adapter = async (config) => {
    requests.push(config);
    const revenue = requests.length === 1 ? 99000000 : 1200000;
    return {
      config, status: 200, statusText: 'OK', headers: {},
      data: { success: true, data: sampleSummary({ totalRevenue: revenue }) },
    };
  };

  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
  );
  assert.match(document.body.textContent ?? '', /99\.000\.000/);

  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    { isConfigured: false, isSignedIn: true, isAdmin: false, isStaff: true, isStaffOrAdmin: true, role: 'STAFF', currentUserId: 2 },
  );
  assert.match(document.body.textContent ?? '', /1\.200\.000/);
  assert.doesNotMatch(document.body.textContent ?? '', /99\.000\.000/);
});
