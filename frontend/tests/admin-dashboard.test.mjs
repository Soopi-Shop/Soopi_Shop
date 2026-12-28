import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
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
  globalThis.Node = dom.window.Node;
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

function shiftIsoDays(iso, deltaDays) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

async function navigateCalendarToMonth(targetIso) {
  const [targetYear, targetMonth] = targetIso.split('-').map(Number);
  for (let i = 0; i < 24; i++) {
    const dialog = document.querySelector('[role="dialog"]');
    assert.ok(dialog);
    const match = /Tháng (\d+), (\d{4})/.exec(dialog.textContent ?? '');
    assert.ok(match);
    const curMonth = Number(match[1]);
    const curYear = Number(match[2]);
    const diff = (targetYear - curYear) * 12 + (targetMonth - curMonth);
    if (diff === 0) return dialog;
    const navBtn = dialog.querySelector(diff > 0 ? 'button[aria-label="Tháng sau"]' : 'button[aria-label="Tháng trước"]');
    assert.ok(navBtn);
    await act(async () => { navBtn.click(); });
  }
  throw new Error(`Could not navigate calendar to ${targetIso}`);
}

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
  assert.equal(dashLib.formatDisplayDate('2026-12-27'), '27/12/2026');

  assert.equal(dashLib.validateDateRange('2026-12-01', '2026-12-06', '2026-12-06'), null);
  assert.equal(dashLib.validateDateRange('2026-12-06', '2026-12-06', '2026-12-06'), null);
  assert.equal(dashLib.validateDateRange('2026-12-01', '2027-01-15', '2026-12-06'), null);
  assert.equal(
    dashLib.validateDateRange('2026-12-07', '2026-12-10', '2026-12-06'),
    'Ngày bắt đầu không được lớn hơn ngày hiện tại.',
  );
  assert.equal(
    dashLib.validateDateRange('2026-12-07', '', '2026-12-06'),
    'Ngày bắt đầu không được lớn hơn ngày hiện tại.',
  );
  assert.match(dashLib.validateDateRange('2026-12-10', '2026-12-01', '2026-12-20'), /Ngày bắt đầu không được lớn hơn ngày kết thúc/);
  assert.match(dashLib.validateDateRange('1999-01-01', '', '2026-12-06'), /2000 đến 2100/);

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

test('previousDateRange covers 7d, 30d, single day, month/year boundaries, missing/future bounds and pre-2000 cutoff', () => {
  const now = new Date('2026-12-27T10:00:00Z');
  assert.deepEqual(dashLib.previousDateRange('2026-12-21', '2026-12-27', now), { from: '2026-12-14', to: '2026-12-20' });
  assert.deepEqual(dashLib.previousDateRange('2026-11-28', '2026-12-27', now), { from: '2026-10-29', to: '2026-11-27' });
  assert.deepEqual(dashLib.previousDateRange('2026-12-27', '2026-12-27', now), { from: '2026-12-26', to: '2026-12-26' });
  assert.deepEqual(dashLib.previousDateRange('2026-01-01', '2026-01-07', now), { from: '2025-12-25', to: '2025-12-31' });
  assert.deepEqual(dashLib.previousDateRange('2026-12-21', '', now), { from: '2026-12-14', to: '2026-12-20' });
  assert.deepEqual(dashLib.previousDateRange('2026-12-21', '2027-01-10', now), { from: '2026-12-14', to: '2026-12-20' });
  assert.equal(dashLib.previousDateRange('', '2026-12-27', now), null);
  assert.equal(dashLib.previousDateRange('', '', now), null);
  assert.equal(dashLib.previousDateRange('2000-01-01', '2000-01-07', now), null);
  assert.deepEqual(dashLib.previousDateRange('2000-01-08', '2000-01-14', now), { from: '2000-01-01', to: '2000-01-07' });
});

test('computeTrend handles increase, decrease, equal, zero baseline, both zero, and tiny changes', () => {
  const up = dashLib.computeTrend(112.5, 100);
  assert.equal(up.direction, 'up');
  assert.equal(up.label, '12,5%');
  assert.equal(up.srText, 'Tăng 12,5% so với kỳ trước');

  const down = dashLib.computeTrend(80, 100);
  assert.equal(down.direction, 'down');
  assert.equal(down.label, '20%');
  assert.equal(down.srText, 'Giảm 20% so với kỳ trước');

  const equal = dashLib.computeTrend(42, 42);
  assert.equal(equal.direction, 'flat');
  assert.equal(equal.label, '0%');

  const fromZero = dashLib.computeTrend(15, 0);
  assert.equal(fromZero.direction, 'up');
  assert.equal(fromZero.label, 'Mới');

  const bothZero = dashLib.computeTrend(0, 0);
  assert.equal(bothZero.direction, 'flat');
  assert.equal(bothZero.label, '0%');

  const tinyUp = dashLib.computeTrend(100001, 100000);
  assert.equal(tinyUp.direction, 'up');
  assert.equal(tinyUp.label, '<0,1%');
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

test('renders Admin dashboard cleanly with Vietnamese copy, no internal tokens, dd/MM/yyyy dates and admin links', async () => {
  await mount(
    h(Routes, null,
      h(Route, { path: '/admin', element: h(AdminLayout) },
        h(Route, { path: 'dashboard', element: h(AdminDashboard) }))),
    { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
  );

  const mainText = document.querySelector('main')?.textContent ?? '';
  assert.match(mainText, /33\.280\.000/);
  assert.match(mainText, /Đơn hoàn tất trong kỳ/);
  assert.match(mainText, /Tổng đơn phát sinh/);
  assert.match(mainText, /Doanh thu theo ngày/);
  assert.match(mainText, /Đơn hàng theo trạng thái/);
  assert.match(mainText, /01\/12\/2026/);
  assert.match(mainText, /03\/12\/2026/);
  assert.match(mainText, /Chờ xác nhận/);
  assert.match(mainText, /Đã xác nhận/);
  assert.match(mainText, /Đang xử lý/);
  assert.match(mainText, /Đang giao hàng/);
  assert.match(mainText, /Hoàn tất/);
  assert.match(mainText, /Đã hủy/);
  assert.match(mainText, /2 \(29%\)/);
  assert.match(mainText, /AMD Ryzen 7 7800X3D/);
  assert.match(mainText, /Hết hàng 0/);
  assert.doesNotMatch(mainText, /3 \/ 5/);
  assert.doesNotMatch(mainText, /Chế độ chỉ xem/);

  for (const forbidden of ['COMPLETED', 'PENDING', 'Low Stock', 'BR-OMS-02', '(UTC)', '(Staff)']) {
    assert.equal(mainText.includes(forbidden), false, `Unexpected forbidden token in dashboard: ${forbidden}`);
  }

  assert.ok(document.querySelector('a[href="/admin/users"]'));
  assert.ok(document.querySelector('a[href="/admin/products/10"]'));

  // InfoHint opens tooltip with comparison range on click
  const revenueHintBtn = document.querySelector('button[aria-label="Giải thích: Doanh thu thực thu"]');
  assert.ok(revenueHintBtn);
  await act(async () => { revenueHintBtn.click(); });
  const tooltip = document.querySelector('[role="tooltip"]');
  assert.ok(tooltip);
  assert.equal(revenueHintBtn.getAttribute('aria-describedby'), tooltip.id);
  assert.match(tooltip.textContent ?? '', /Tổng tiền của các đơn đã hoàn tất, tính theo ngày hoàn tất\./);
  assert.match(tooltip.textContent ?? '', /Biến động so với \d{2}\/\d{2}\/\d{4} – \d{2}\/\d{2}\/\d{4}\./);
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

  const mainText = document.querySelector('main')?.textContent ?? '';
  assert.match(mainText, /Chế độ chỉ xem/);
  assert.doesNotMatch(mainText, /\(Staff\)/);
  assert.match(mainText, /33\.280\.000/);
  assert.ok(document.querySelector('a[href="/admin/dashboard"]'));
  assert.ok(document.querySelector('a[href="/admin/orders"]'));
  assert.equal(document.querySelector('a[href="/admin/users"]'), null);
  assert.equal(document.querySelector('a[href="/admin/products"]'), null);
  assert.equal(document.querySelector('a[href="/admin/products/10"]'), null);
});

test('fetches current and previous periods on mount, refetches both on refresh, and drops trend on All Time', async () => {
  api.defaults.adapter = async (config) => {
    requests.push(config);
    const isPrev = config.params?.topLimit === 1;
    const summary = isPrev
      ? sampleSummary({ totalRevenue: 20000000, completedOrders: 2, totalOrders: 10 })
      : sampleSummary({ totalRevenue: 25000000, completedOrders: 2, totalOrders: 8 });
    return {
      config, status: 200, statusText: 'OK', headers: {},
      data: { success: true, data: summary },
    };
  };

  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
  );

  // Default 30d preset sends 2 requests: current (topLimit 5) and previous (topLimit 1)
  assert.equal(requests.length, 2);
  const currentReq = requests.find((r) => r.params.topLimit === 5);
  const prevReq = requests.find((r) => r.params.topLimit === 1);
  assert.ok(currentReq && prevReq);
  assert.equal(prevReq.params.lowStockLimit, 1);

  const expectedRange = dashLib.datePresetRange('30d');
  const expectedPrev = dashLib.previousDateRange(expectedRange.from, expectedRange.to);
  assert.equal(currentReq.params.from, expectedRange.from);
  assert.equal(currentReq.params.to, expectedRange.to);
  assert.equal(prevReq.params.from, expectedPrev.from);
  assert.equal(prevReq.params.to, expectedPrev.to);

  const text = document.body.textContent ?? '';
  assert.match(text, /Tăng 25% so với kỳ trước/);
  assert.match(text, /Không đổi so với kỳ trước/);
  assert.match(text, /Giảm 20% so với kỳ trước/);

  // Refresh button refetches both current and previous periods
  const refreshBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Làm mới');
  assert.ok(refreshBtn);
  await act(async () => { refreshBtn.click(); });
  await settle();
  assert.equal(requests.length, 4);

  // Switching to "Tất cả thời gian" sends only 1 new request and hides trends
  const allBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Tất cả thời gian');
  assert.ok(allBtn);
  await act(async () => { allBtn.click(); });
  await settle();

  assert.equal(requests.length, 5);
  assert.equal(requests[4].params.from, undefined);
  assert.equal(requests[4].params.to, undefined);
  assert.doesNotMatch(document.body.textContent ?? '', /so với kỳ trước/);
});

test('keeps rendering dashboard without error alert when previous-period query fails', async () => {
  api.defaults.adapter = async (config) => {
    requests.push(config);
    if (config.params?.topLimit === 1) {
      throw new AxiosError('prev failed', 'ERR', config, undefined, {
        status: 500, statusText: 'Error', headers: {}, config,
        data: { success: false, error: { code: 'INTERNAL_ERROR', message: 'boom' } },
      });
    }
    return {
      config, status: 200, statusText: 'OK', headers: {},
      data: { success: true, data: sampleSummary({ totalRevenue: 44000000 }) },
    };
  };

  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
  );

  assert.equal(requests.length, 2);
  assert.equal(document.querySelector('[role="alert"]'), null);
  assert.match(document.body.textContent ?? '', /44\.000\.000/);
  assert.doesNotMatch(document.body.textContent ?? '', /so với kỳ trước/);
});

test('always renders product and variant on one line in both tables, omitting blank or already-included variants without SKU sublines', async () => {
  api.defaults.adapter = async (config) => {
    requests.push(config);
    return {
      config, status: 200, statusText: 'OK', headers: {},
      data: {
        success: true,
        data: sampleSummary({
          topSellingProducts: [
            {
              productId: 20, variantId: 201, productName: 'SSD Samsung 990 PRO',
              variantName: '1TB NVMe', sku: 'SSD-990-1TB', totalQuantitySold: 5, totalRevenue: 15000000, currentStock: 10,
            },
            {
              productId: 10, variantId: 100, productName: 'AMD Ryzen 7 7800X3D',
              variantName: 'Box', sku: 'AMD-7800X3D', totalQuantitySold: 2, totalRevenue: 19780000, currentStock: 3,
            },
            {
              productId: 30, variantId: 301, productName: 'RAM DDR5 32GB',
              variantName: '32GB', sku: 'RAM-DDR5-32', totalQuantitySold: 1, totalRevenue: 3200000, currentStock: 6,
            },
            {
              productId: 40, variantId: 401, productName: 'Mainboard B650',
              variantName: '   ', sku: 'MB-B650', totalQuantitySold: 1, totalRevenue: 4500000, currentStock: 2,
            },
          ],
          lowStockVariants: [
            {
              variantId: 100, productId: 10, productName: 'AMD Ryzen 7 7800X3D',
              variantName: 'Box', sku: 'AMD-7800X3D', stockQuantity: 3, lowStockThreshold: 5, salePrice: 9890000,
            },
            {
              variantId: 202, productId: 20, productName: 'SSD Samsung 990 PRO 2TB',
              variantName: '2tb', sku: 'SSD-990-2TB', stockQuantity: 1, lowStockThreshold: 5, salePrice: 5500000,
            },
          ],
        }),
      },
    };
  };

  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
  );

  const topTable = document.querySelector('section[aria-label="Top linh kiện bán chạy"]');
  const lowTable = document.querySelector('section[aria-label="Sản phẩm sắp hết hàng"]');
  assert.ok(topTable && lowTable);

  const topNameCells = [...topTable.querySelectorAll('tbody tr td:first-child')];
  assert.deepEqual(
    topNameCells.map((cell) => cell.textContent?.trim()),
    [
      'SSD Samsung 990 PRO – 1TB NVMe',
      'AMD Ryzen 7 7800X3D – Box',
      'RAM DDR5 32GB',
      'Mainboard B650',
    ],
  );
  for (const cell of topNameCells) {
    assert.equal(cell.querySelectorAll('p').length, 1);
  }
  assert.doesNotMatch(topTable.textContent ?? '', /SSD-990-1TB|AMD-7800X3D|RAM-DDR5-32|MB-B650/);

  const lowNameCells = [...lowTable.querySelectorAll('tbody tr td:first-child')];
  assert.deepEqual(
    lowNameCells.map((cell) => cell.textContent?.trim()),
    [
      'AMD Ryzen 7 7800X3D – Box',
      'SSD Samsung 990 PRO 2TB',
    ],
  );
  for (const cell of lowNameCells) {
    assert.equal(cell.querySelectorAll('p').length, 1);
  }
  assert.doesNotMatch(lowTable.textContent ?? '', /AMD-7800X3D|SSD-990-2TB/);
});

test('uses Vietnam time (UTC+7) for today, presets, validation, previousDateRange, and Từ ngày picker', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-01T18:00:00Z') });
  try {
    assert.equal(dashLib.formatIsoDateVietnam(new Date()), '2026-12-02');
    assert.deepEqual(dashLib.datePresetRange('7d'), { from: '2026-11-26', to: '2026-12-02' });
    assert.deepEqual(dashLib.datePresetRange('30d'), { from: '2026-11-03', to: '2026-12-02' });
    assert.equal(dashLib.validateDateRange('2026-12-02', '2026-12-02'), null);
    assert.equal(
      dashLib.validateDateRange('2026-12-03', '2026-12-03'),
      'Ngày bắt đầu không được lớn hơn ngày hiện tại.',
    );
    assert.deepEqual(dashLib.previousDateRange('2026-12-02', ''), { from: '2026-12-01', to: '2026-12-01' });

    await mount(
      h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
      { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
    );

    const currentReq = requests.find((r) => r.params.topLimit === 5);
    assert.ok(currentReq);
    assert.equal(currentReq.params.from, '2026-11-03');
    assert.equal(currentReq.params.to, '2026-12-02');

    const fromTrigger = document.querySelector('button[aria-label="Từ ngày"]');
    assert.ok(fromTrigger);
    await act(async () => { fromTrigger.click(); });

    const dialog = await navigateCalendarToMonth('2026-12-02');
    const vnTodayBtn = dialog.querySelector('button[data-date="2026-12-02"]');
    const vnTomorrowBtn = dialog.querySelector('button[data-date="2026-12-03"]');
    assert.ok(vnTodayBtn && vnTomorrowBtn);
    assert.equal(vnTodayBtn.disabled, false);
    assert.equal(vnTodayBtn.getAttribute('aria-current'), 'date');
    assert.equal(vnTomorrowBtn.disabled, true);

    await act(async () => { vnTodayBtn.click(); });
    assert.match(fromTrigger.textContent ?? '', /02\/12\/2026/);

    const submitBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Áp dụng');
    assert.ok(submitBtn);
    await act(async () => { submitBtn.click(); });
    await settle();

    assert.equal(document.querySelector('[role="alert"]'), null);
    const appliedReq = requests.filter((r) => r.params.topLimit === 5).at(-1);
    assert.equal(appliedReq?.params.from, '2026-12-02');
    assert.equal(appliedReq?.params.to, '2026-12-02');
  } finally {
    mock.timers.reset();
  }
});

test('blocks future start date and reversed custom date ranges without sending API requests', async () => {
  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
  );
  assert.equal(requests.length, 2);

  const todayIso = dashLib.formatIsoDateVietnam(new Date());
  const tomorrowIso = shiftIsoDays(todayIso, 1);
  const fiveDaysAgo = shiftIsoDays(todayIso, -5);
  const tenDaysAgo = shiftIsoDays(todayIso, -10);
  const fifteenDaysAgo = shiftIsoDays(todayIso, -15);

  // 1. Future start date is disabled in "Từ ngày" calendar
  const fromTrigger = document.querySelector('button[aria-label="Từ ngày"]');
  const toTrigger = document.querySelector('button[aria-label="Đến ngày"]');
  assert.ok(fromTrigger && toTrigger);

  await act(async () => { fromTrigger.click(); });
  let dialog = await navigateCalendarToMonth(tomorrowIso);
  const tomorrowBtn = dialog.querySelector(`button[data-date="${tomorrowIso}"]`);
  assert.ok(tomorrowBtn);
  assert.equal(tomorrowBtn.disabled, true);
  await act(async () => { tomorrowBtn.click(); });
  assert.equal(requests.length, 2);

  // Close calendar
  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });

  // 2. Pick "Đến ngày" = tenDaysAgo; dates after tenDaysAgo (e.g. fiveDaysAgo) are disabled in "Từ ngày"
  await act(async () => { toTrigger.click(); });
  dialog = await navigateCalendarToMonth(tenDaysAgo);
  const tenDaysAgoBtn = dialog.querySelector(`button[data-date="${tenDaysAgo}"]`);
  assert.ok(tenDaysAgoBtn);
  assert.equal(tenDaysAgoBtn.disabled, false);
  await act(async () => { tenDaysAgoBtn.click(); });

  await act(async () => { fromTrigger.click(); });
  dialog = await navigateCalendarToMonth(fiveDaysAgo);
  const fiveDaysAgoBtn = dialog.querySelector(`button[data-date="${fiveDaysAgo}"]`);
  assert.ok(fiveDaysAgoBtn);
  assert.equal(fiveDaysAgoBtn.disabled, true);
  await act(async () => { fiveDaysAgoBtn.click(); });

  // 3. Pick valid "Từ ngày" = tenDaysAgo, then verify earlier dates (fifteenDaysAgo) are disabled in "Đến ngày"
  dialog = await navigateCalendarToMonth(tenDaysAgo);
  await act(async () => { dialog.querySelector(`button[data-date="${tenDaysAgo}"]`).click(); });

  await act(async () => { toTrigger.click(); });
  dialog = await navigateCalendarToMonth(fifteenDaysAgo);
  const fifteenDaysAgoBtn = dialog.querySelector(`button[data-date="${fifteenDaysAgo}"]`);
  assert.ok(fifteenDaysAgoBtn);
  assert.equal(fifteenDaysAgoBtn.disabled, true);
  await act(async () => { fifteenDaysAgoBtn.click(); });

  // Still no extra requests sent during blocked interactions
  assert.equal(requests.length, 2);

  // Apply valid single-day range (tenDaysAgo..tenDaysAgo) -> sends current + previous (2 new requests)
  const submitBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Áp dụng');
  await act(async () => { submitBtn.click(); });
  await settle();
  assert.equal(requests.length, 4);
});

test('isolates dashboard cache across different user sessions', async () => {
  api.defaults.adapter = async (config) => {
    requests.push(config);
    const authHeader = config.headers.get('Authorization');
    const revenue = authHeader === 'Bearer admin-1-jwt' ? 99000000 : 1200000;
    return {
      config, status: 200, statusText: 'OK', headers: {},
      data: { success: true, data: sampleSummary({ totalRevenue: revenue }) },
    };
  };

  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    {
      isConfigured: false,
      isSignedIn: true,
      isAdmin: true,
      isStaffOrAdmin: true,
      role: 'ADMIN',
      currentUserId: 1,
      getToken: async () => 'admin-1-jwt',
    },
  );
  assert.match(document.body.textContent ?? '', /99\.000\.000/);

  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    {
      isConfigured: false,
      isSignedIn: true,
      isAdmin: false,
      isStaff: true,
      isStaffOrAdmin: true,
      role: 'STAFF',
      currentUserId: 2,
      getToken: async () => 'staff-2-jwt',
    },
  );
  assert.match(document.body.textContent ?? '', /1\.200\.000/);
  assert.doesNotMatch(document.body.textContent ?? '', /99\.000\.000/);
});

test('places status live region inline beside refresh button, spaces section headings, and clamps InfoHint to clientWidth', async () => {
  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
  );

  // Header status region sits immediately left of "Làm mới" without min-h-5 spacer
  const header = document.querySelector('header');
  assert.ok(header);
  const statusEl = header.querySelector('[role="status"]');
  const refreshBtn = [...header.querySelectorAll('button')].find((b) => b.textContent === 'Làm mới');
  assert.ok(statusEl && refreshBtn);
  assert.equal(statusEl.getAttribute('aria-live'), 'polite');
  assert.equal(statusEl.nextElementSibling, refreshBtn);
  assert.equal(statusEl.classList.contains('min-h-5'), false);

  // All 4 section headings have uniform 16px bottom spacing without stacking space-y-*
  const headingTitles = [
    'Doanh thu theo ngày',
    'Đơn hàng theo trạng thái',
    'Top linh kiện bán chạy',
    'Sản phẩm sắp hết hàng',
  ];
  for (const title of headingTitles) {
    const section = document.querySelector(`section[aria-label="${title}"]`);
    assert.ok(section, `Missing section ${title}`);
    assert.doesNotMatch(section.className, /\bspace-y-/);
    const heading = section.querySelector('h2');
    assert.ok(heading);
    assert.match(heading.className, /\bmb-4!/);
    assert.doesNotMatch(heading.className, /\bm-0!/);
  }

  // InfoHint clamps within documentElement.clientWidth (375) even when window.innerWidth is 439
  const origDocClientWidth = Object.getOwnPropertyDescriptor(document.documentElement, 'clientWidth');
  const origInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
  const origGetBCR = window.Element.prototype.getBoundingClientRect;

  const makeRect = (left, width) => ({
    x: left,
    y: 0,
    top: 0,
    left,
    width,
    height: 24,
    right: left + width,
    bottom: 24,
    toJSON() {
      return this;
    },
  });

  let hintWrapper;
  try {
    let viewportWidth = 375;
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      get: () => viewportWidth,
    });
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 439,
    });

    const hintBtn = document.querySelector('button[aria-label="Giải thích: Doanh thu thực thu"]');
    assert.ok(hintBtn);
    hintWrapper = hintBtn.parentElement;
    assert.ok(hintWrapper);

    let wrapperLeft = 346;
    let tooltipMeasured = false;
    window.Element.prototype.getBoundingClientRect = function () {
      if (this === hintWrapper || this === hintBtn) {
        return makeRect(wrapperLeft, 24);
      }
      if (this.getAttribute('role') === 'tooltip') {
        tooltipMeasured = true;
      }
      return makeRect(0, 0);
    };

    let insertedStyle = null;
    const origAppendChild = hintWrapper.appendChild.bind(hintWrapper);
    const origInsertBefore = hintWrapper.insertBefore.bind(hintWrapper);
    const captureTooltip = (node) => {
      if (node?.getAttribute?.('role') === 'tooltip' && insertedStyle === null) {
        insertedStyle = {
          left: node.style.left,
          width: node.style.width,
          transform: node.style.transform,
        };
      }
    };
    hintWrapper.appendChild = (node) => {
      captureTooltip(node);
      return origAppendChild(node);
    };
    hintWrapper.insertBefore = (node, refNode) => {
      captureTooltip(node);
      return origInsertBefore(node, refNode);
    };

    // Click open overflowing right edge (naturalRight = 370 > 363) -> left = -239px (107..363) immediately on first open
    await act(async () => {
      hintBtn.click();
    });
    let tooltip = document.querySelector('[role="tooltip"]');
    assert.ok(tooltip);
    assert.deepEqual(insertedStyle, { left: '-239px', width: '256px', transform: '' });
    assert.equal(tooltip.style.left, '-239px');
    assert.equal(tooltip.style.width, '256px');
    assert.equal(tooltip.style.transform, '');
    assert.equal(tooltipMeasured, false);
    assert.doesNotMatch(tooltip.className, /\bright-0\b|\bw-64\b|\bmax-w-\[/);

    // Close and test overflowing left edge (naturalRight = 200, naturalLeft = -56 < 12) -> left = -164px (12..268)
    await act(async () => {
      hintBtn.click();
    });
    wrapperLeft = 176;
    await act(async () => {
      hintBtn.click();
    });
    tooltip = document.querySelector('[role="tooltip"]');
    assert.ok(tooltip);
    assert.equal(tooltip.style.left, '-164px');
    assert.equal(tooltip.style.width, '256px');
    assert.equal(tooltip.style.transform, '');
    assert.equal(tooltipMeasured, false);

    // Resize while open recomputes width (min(256, 260 - 24) = 236) and left (12 - 200 = -188px)
    viewportWidth = 260;
    wrapperLeft = 200;
    await act(async () => {
      window.dispatchEvent(new window.Event('resize'));
    });
    assert.equal(tooltip.style.left, '-188px');
    assert.equal(tooltip.style.width, '236px');
    assert.equal(tooltip.style.transform, '');

    // Close and verify focus open computes position before mount
    viewportWidth = 375;
    wrapperLeft = 346;
    await act(async () => {
      hintBtn.click();
    });
    assert.equal(document.querySelector('[role="tooltip"]'), null);

    await act(async () => {
      hintBtn.focus();
    });
    tooltip = document.querySelector('[role="tooltip"]');
    assert.ok(tooltip);
    assert.equal(tooltip.style.left, '-239px');
    assert.equal(tooltip.style.width, '256px');
    assert.equal(tooltip.style.transform, '');

    await act(async () => {
      hintBtn.blur();
    });
    assert.equal(document.querySelector('[role="tooltip"]'), null);

    // Verify hover open computes position before mount
    wrapperLeft = 176;
    await act(async () => {
      hintWrapper.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
    });
    tooltip = document.querySelector('[role="tooltip"]');
    assert.ok(tooltip);
    assert.equal(tooltip.style.left, '-164px');
    assert.equal(tooltip.style.width, '256px');
    assert.equal(tooltip.style.transform, '');
    assert.equal(tooltipMeasured, false);

    await act(async () => {
      hintWrapper.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    });
    assert.equal(document.querySelector('[role="tooltip"]'), null);
  } finally {
    if (hintWrapper) {
      delete hintWrapper.appendChild;
      delete hintWrapper.insertBefore;
    }
    window.Element.prototype.getBoundingClientRect = origGetBCR;
    if (origDocClientWidth) {
      Object.defineProperty(document.documentElement, 'clientWidth', origDocClientWidth);
    } else {
      delete document.documentElement.clientWidth;
    }
    if (origInnerWidth) {
      Object.defineProperty(window, 'innerWidth', origInnerWidth);
    }
  }
});

test('renders both operational tables with text-base cells, tabular-nums without font-mono, and plain colored low-stock cells', async () => {
  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
  );

  const topSection = document.querySelector('section[aria-label="Top linh kiện bán chạy"]');
  const lowSection = document.querySelector('section[aria-label="Sản phẩm sắp hết hàng"]');
  assert.ok(topSection && lowSection);

  const topTable = topSection.querySelector('table');
  const lowTable = lowSection.querySelector('table');
  assert.ok(topTable && lowTable);

  for (const table of [topTable, lowTable]) {
    assert.ok(table.classList.contains('text-base'));
    const headerRow = table.querySelector('thead tr');
    assert.ok(headerRow);
    assert.ok(headerRow.classList.contains('text-xs'));
    assert.equal(headerRow.classList.contains('text-[11.5px]'), false);
  }

  const topRow = topTable.querySelector('tbody tr');
  assert.ok(topRow);
  const topCells = [...topRow.querySelectorAll('td')];
  assert.equal(topCells.length, 4);
  for (const numericCell of topCells.slice(1)) {
    assert.ok(numericCell.classList.contains('tabular-nums'));
    assert.equal(numericCell.classList.contains('font-mono'), false);
    assert.equal(numericCell.querySelector('.font-mono'), null);
  }

  const lowRows = [...lowTable.querySelectorAll('tbody tr')];
  assert.equal(lowRows.length, 2);

  const [zeroRow, positiveRow] = lowRows;
  const zeroStockCell = zeroRow.querySelectorAll('td')[1];
  const zeroPriceCell = zeroRow.querySelectorAll('td')[2];
  const positiveStockCell = positiveRow.querySelectorAll('td')[1];
  const positivePriceCell = positiveRow.querySelectorAll('td')[2];

  for (const numericCell of [zeroStockCell, zeroPriceCell, positiveStockCell, positivePriceCell]) {
    assert.ok(numericCell);
    assert.ok(numericCell.classList.contains('tabular-nums'));
    assert.equal(numericCell.classList.contains('font-mono'), false);
    assert.equal(numericCell.querySelector('.font-mono'), null);
  }

  for (const stockCell of [zeroStockCell, positiveStockCell]) {
    assert.ok(stockCell.classList.contains('font-semibold'));
    assert.ok(stockCell.classList.contains('text-right'));
    for (const forbidden of ['bg-red-50', 'bg-amber-50', 'rounded-full']) {
      assert.equal(stockCell.classList.contains(forbidden), false);
      assert.equal(stockCell.querySelector(`.${forbidden}`), null);
    }
  }

  assert.ok(zeroStockCell.classList.contains('text-red-700'));
  const srOnly = zeroStockCell.querySelector('.sr-only');
  assert.ok(srOnly);
  assert.match(srOnly.textContent ?? '', /Hết hàng/);

  assert.ok(positiveStockCell.classList.contains('text-amber-700'));
  assert.equal(positiveStockCell.querySelector('.sr-only'), null);

  const viewLinks = [...lowTable.querySelectorAll('a[href^="/admin/products/"]')];
  assert.equal(viewLinks.length, 2);
  for (const link of viewLinks) {
    assert.ok(link.classList.contains('text-sm'));
    assert.equal(link.classList.contains('text-xs'), false);
  }
});

test('uses consistent price typography across revenue/sale-price cells and removes font-mono across the entire dashboard', async () => {
  await mount(
    h(Routes, null, h(Route, { path: '/admin/dashboard', element: h(AdminDashboard) })),
    { isConfigured: false, isSignedIn: true, isAdmin: true, isStaffOrAdmin: true, role: 'ADMIN', currentUserId: 1 },
  );

  // Entire dashboard has no .font-mono elements
  assert.equal(document.querySelector('.font-mono'), null);

  // "Doanh số" cell in Top Selling and "Giá bán" cells in Low Stock share the same typography classes
  const topSection = document.querySelector('section[aria-label="Top linh kiện bán chạy"]');
  const lowSection = document.querySelector('section[aria-label="Sản phẩm sắp hết hàng"]');
  assert.ok(topSection && lowSection);

  const revenueCell = topSection.querySelector('tbody tr')?.querySelectorAll('td')[2];
  const priceCells = [...lowSection.querySelectorAll('tbody tr')].map((row) => row.querySelectorAll('td')[2]);
  assert.ok(revenueCell && priceCells.length === 2);

  for (const moneyCell of [revenueCell, ...priceCells]) {
    assert.ok(moneyCell);
    assert.ok(moneyCell.classList.contains('tabular-nums'));
    assert.ok(moneyCell.classList.contains('text-zinc-800'));
    assert.ok(moneyCell.classList.contains('text-right'));
    assert.ok(moneyCell.classList.contains('whitespace-nowrap'));
    assert.equal(moneyCell.classList.contains('font-semibold'), false);
    assert.equal(moneyCell.classList.contains('text-emerald-700'), false);
    assert.equal(moneyCell.classList.contains('font-mono'), false);
  }

  // Daily revenue list items: date and amount are text-sm with tabular-nums, no font-mono, amount not font-semibold
  const dailySection = document.querySelector('section[aria-label="Doanh thu theo ngày"]');
  assert.ok(dailySection);
  const dailyItems = [...dailySection.querySelectorAll('ul li')];
  assert.equal(dailyItems.length, 2);
  for (const item of dailyItems) {
    const [dateEl, amountEl] = item.querySelectorAll('span');
    assert.ok(dateEl && amountEl);
    assert.ok(dateEl.classList.contains('text-sm'));
    assert.ok(dateEl.classList.contains('tabular-nums'));
    assert.ok(dateEl.classList.contains('text-zinc-500'));
    assert.equal(dateEl.classList.contains('text-xs'), false);
    assert.equal(dateEl.classList.contains('font-mono'), false);

    assert.ok(amountEl.classList.contains('text-sm'));
    assert.ok(amountEl.classList.contains('tabular-nums'));
    assert.ok(amountEl.classList.contains('text-zinc-800'));
    assert.equal(amountEl.classList.contains('text-xs'), false);
    assert.equal(amountEl.classList.contains('font-semibold'), false);
    assert.equal(amountEl.classList.contains('font-mono'), false);
  }

  // Order status breakdown counts & percentages use text-sm and tabular-nums without font-mono
  const statusSection = document.querySelector('section[aria-label="Đơn hàng theo trạng thái"]');
  assert.ok(statusSection);
  const statusCounts = [...statusSection.querySelectorAll('span.whitespace-nowrap')];
  assert.equal(statusCounts.length, 6);
  for (const countEl of statusCounts) {
    assert.ok(countEl.classList.contains('text-sm'));
    assert.ok(countEl.classList.contains('tabular-nums'));
    assert.ok(countEl.classList.contains('font-bold'));
    assert.equal(countEl.classList.contains('text-xs'), false);
    assert.equal(countEl.classList.contains('font-mono'), false);
  }

  // KPI cards keep bold xl tabular-nums without font-mono
  const kpiCards = [...document.querySelectorAll('[aria-label="Chỉ số tổng quan"] article')];
  assert.equal(kpiCards.length, 4);
  for (const card of kpiCards) {
    const valueEl = card.querySelectorAll('p')[1];
    assert.ok(valueEl);
    assert.ok(valueEl.classList.contains('text-xl'));
    assert.ok(valueEl.classList.contains('font-extrabold'));
    assert.ok(valueEl.classList.contains('tabular-nums'));
    assert.equal(valueEl.classList.contains('font-mono'), false);
  }
});
