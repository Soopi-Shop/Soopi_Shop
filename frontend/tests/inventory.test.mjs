import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let dom, server, createRoot, root, client, AuthContext, RequireStaffOrAdmin, AdminLayout, AdminInventory, ToastViewport, clearToasts, api, requests;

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
  globalThis.Node = dom.window.Node;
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
  ({ ToastViewport } = await server.ssrLoadModule('/src/components/ToastViewport.tsx'));
  ({ clearToasts } = await server.ssrLoadModule('/src/lib/toast.ts'));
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
  clearToasts();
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
            h(ToastViewport),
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
  assert.match(document.body.textContent, /Quản lý kho hàng/);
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
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog, 'Expected dialog role on adjustment modal');
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  const adjustLabelledBy = dialog.getAttribute('aria-labelledby');
  assert.ok(adjustLabelledBy, 'Expected aria-labelledby on adjustment modal');
  const adjustHeading = document.getElementById(adjustLabelledBy);
  assert.equal(adjustHeading?.tagName, 'H2');
  const adjustHeadingClasses = adjustHeading.className.split(/\s+/);
  assert.ok(adjustHeadingClasses.includes('mb-4!'), 'Expected adjustment dialog h2 to have mb-4!');
  assert.ok(!adjustHeadingClasses.includes('m-0!'), 'Expected adjustment dialog h2 not to have m-0!');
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

test('Inventory UI follows style guide: headers, stock cell, dialogs, and clean Vietnamese labels', async () => {
  const forbiddenLabels = ['STOCK_IN', 'ORDER_DEDUCT', 'Stock In', 'BF-07', '≤ ngưỡng'];
  const assertNoForbiddenText = (contextLabel) => {
    const text = document.body.textContent ?? '';
    for (const forbidden of forbiddenLabels) {
      assert.equal(text.includes(forbidden), false, `Unexpected "${forbidden}" in ${contextLabel}`);
    }
  };

  await renderInventory('ADMIN');
  await settle();

  // SKU tab: clean labels, new column order, stock cell without background class
  assertNoForbiddenText('SKU tab');

  const skuHeaders = [...document.querySelectorAll('table thead th')].map((th) => th.textContent.trim());
  assert.deepEqual(skuHeaders, [
    'Sản phẩm',
    'Danh mục',
    'Giá bán',
    'Tồn kho',
    'Trạng thái',
    'Thao tác',
  ]);
  assert.equal(skuHeaders.includes('Ngưỡng'), false);

  const firstRowCells = [...document.querySelectorAll('table tbody tr td')];
  assert.equal(firstRowCells.length, 6);
  const stockCell = firstRowCells[3];
  assert.equal(stockCell.textContent.trim(), '3');
  assert.doesNotMatch(stockCell.className, /\bbg-/);
  for (const child of stockCell.querySelectorAll('*')) {
    assert.doesNotMatch(child.className, /\bbg-/);
  }

  // Stock In modal: role="dialog" and clean labels
  const stockInBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Nhập kho');
  assert.ok(stockInBtn, 'Expected Nhập kho button');
  await act(async () => { stockInBtn.click(); });

  const stockInDialog = document.querySelector('[role="dialog"]');
  assert.ok(stockInDialog, 'Expected role="dialog" on Stock In modal');
  assert.equal(stockInDialog.getAttribute('aria-modal'), 'true');
  const labelledBy = stockInDialog.getAttribute('aria-labelledby');
  assert.ok(labelledBy, 'Expected aria-labelledby on Stock In modal');
  const stockInHeading = document.getElementById(labelledBy);
  assert.equal(stockInHeading?.tagName, 'H2');
  assert.equal(stockInHeading?.textContent.trim(), 'Phiếu nhập kho');
  const stockInHeadingClasses = stockInHeading.className.split(/\s+/);
  assert.ok(stockInHeadingClasses.includes('mb-4!'), 'Expected Stock In dialog h2 to have mb-4!');
  assert.ok(!stockInHeadingClasses.includes('m-0!'), 'Expected Stock In dialog h2 not to have m-0!');
  assertNoForbiddenText('Stock In modal');

  const cancelBtn = [...stockInDialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Hủy');
  assert.ok(cancelBtn);
  await act(async () => { cancelBtn.click(); });

  // Transactions tab: clean labels and column order
  const txTabBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Nhật ký biến động kho');
  assert.ok(txTabBtn);
  await act(async () => { txTabBtn.click(); });
  await settle();

  assertNoForbiddenText('Transactions tab');

  const txHeaders = [...document.querySelectorAll('table thead th')].map((th) => th.textContent.trim());
  assert.deepEqual(txHeaders, [
    'Thời gian',
    'Sản phẩm',
    'Loại',
    'Trước',
    'Thay đổi',
    'Sau',
    'Ghi chú / Lý do',
    'Người thực hiện',
  ]);

  const txCells = [...document.querySelectorAll('table tbody tr td')];
  assert.equal(txCells.length, 8);
  const timeLines = [...txCells[0].querySelectorAll('div')];
  assert.equal(timeLines.length, 2);
  const expectedDate = new Date('2026-12-12T03:00:00Z').toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const expectedTime = new Date('2026-12-12T03:00:00Z').toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  assert.equal(timeLines[0].textContent.trim(), expectedDate);
  assert.ok(timeLines[0].className.split(/\s+/).includes('text-zinc-800'));
  assert.ok(timeLines[0].className.split(/\s+/).includes('whitespace-nowrap'));
  assert.equal(timeLines[1].textContent.trim(), expectedTime);
  assert.ok(timeLines[1].className.split(/\s+/).includes('text-zinc-500'));
  assert.ok(timeLines[1].className.split(/\s+/).includes('whitespace-nowrap'));

  assert.ok(txCells[6].className.split(/\s+/).includes('min-w-[10rem]'));
  const performerLines = [...txCells[7].querySelectorAll('div')];
  assert.equal(performerLines.length, 2);
  assert.ok(performerLines[1].className.split(/\s+/).includes('break-all'));
});

test('Inventory filter comboboxes pass stockFilter and transactionType to the API', async () => {
  await renderInventory('STAFF');
  await settle();

  assert.equal(document.querySelector('select'), null);
  const stockTrigger = document.querySelector('button[role="combobox"][aria-label="Lọc trạng thái tồn kho"]');
  assert.ok(stockTrigger);
  await act(async () => { stockTrigger.click(); });
  const lowStockOption = [...document.querySelectorAll('[role="option"]')].find((el) => el.textContent.trim() === 'Sắp hết hàng');
  assert.ok(lowStockOption);
  await act(async () => { lowStockOption.click(); });
  await settle();
  const skuReqs = requests.filter((r) => (r.url ?? '').includes('/inventory/skus'));
  assert.equal(skuReqs.at(-1)?.params?.stockFilter, 'LOW_STOCK');
  assert.equal(skuReqs.at(-1)?.params?.page, 0);

  const txTabBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Nhật ký biến động kho');
  assert.ok(txTabBtn);
  await act(async () => { txTabBtn.click(); });
  await settle();

  assert.equal(document.querySelector('select'), null);
  const txTrigger = document.querySelector('button[role="combobox"][aria-label="Loại giao dịch kho"]');
  assert.ok(txTrigger);
  await act(async () => { txTrigger.click(); });
  const adjustOption = [...document.querySelectorAll('[role="option"]')].find((el) => el.textContent.trim() === 'Kiểm kê');
  assert.ok(adjustOption);
  await act(async () => { adjustOption.click(); });
  await settle();
  const txReqs = requests.filter((r) => (r.url ?? '').includes('/inventory/transactions'));
  assert.equal(txReqs.at(-1)?.params?.transactionType, 'ADJUSTMENT');
  assert.equal(txReqs.at(-1)?.params?.page, 0);
});

test('Inventory SKU table sorts by name, price, stock and resets page to 0', async () => {
  api.defaults.adapter = async (config) => {
    requests.push(config);
    const page = config.params?.page ?? 0;
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: {
        success: true,
        data: { ...sampleSkus(), page, totalElements: 25, totalPages: 2 },
      },
    };
  };

  await renderInventory('STAFF');
  await settle();

  const nextBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Trang sau');
  assert.ok(nextBtn);
  await act(async () => { nextBtn.click(); });
  await settle();
  assert.equal(requests.filter((r) => (r.url ?? '').includes('/inventory/skus')).at(-1)?.params?.page, 1);

  const headerButton = (label) =>
    [...document.querySelectorAll('table thead th button')].find((b) => b.textContent.trim() === label);

  // Sản phẩm: name,asc -> name,desc -> default (undefined)
  const nameBtn = headerButton('Sản phẩm');
  assert.ok(nameBtn);
  await act(async () => { nameBtn.click(); });
  await settle();
  let lastSkuReq = requests.filter((r) => (r.url ?? '').includes('/inventory/skus')).at(-1);
  assert.equal(lastSkuReq?.params?.sort, 'name,asc');
  assert.equal(lastSkuReq?.params?.page, 0);
  assert.equal(nameBtn.closest('th')?.getAttribute('aria-sort'), 'ascending');

  await act(async () => { nameBtn.click(); });
  await settle();
  lastSkuReq = requests.filter((r) => (r.url ?? '').includes('/inventory/skus')).at(-1);
  assert.equal(lastSkuReq?.params?.sort, 'name,desc');
  assert.equal(nameBtn.closest('th')?.getAttribute('aria-sort'), 'descending');

  await act(async () => { nameBtn.click(); });
  await settle();
  lastSkuReq = requests.filter((r) => (r.url ?? '').includes('/inventory/skus')).at(-1);
  assert.equal(lastSkuReq?.params?.sort, undefined);
  assert.equal(nameBtn.closest('th')?.getAttribute('aria-sort'), 'none');

  // Giá bán: price,desc -> price,asc -> undefined
  const priceBtn = headerButton('Giá bán');
  assert.ok(priceBtn);
  await act(async () => { priceBtn.click(); });
  await settle();
  assert.equal(requests.filter((r) => (r.url ?? '').includes('/inventory/skus')).at(-1)?.params?.sort, 'price,desc');

  await act(async () => { priceBtn.click(); });
  await settle();
  assert.equal(requests.filter((r) => (r.url ?? '').includes('/inventory/skus')).at(-1)?.params?.sort, 'price,asc');

  // Tồn kho: stock,desc
  const stockBtn = headerButton('Tồn kho');
  assert.ok(stockBtn);
  await act(async () => { stockBtn.click(); });
  await settle();
  assert.equal(requests.filter((r) => (r.url ?? '').includes('/inventory/skus')).at(-1)?.params?.sort, 'stock,desc');
});

test('Stock-in and adjustment cancel buttons are disabled while their mutations are pending', async () => {
  let releaseStockIn;
  let releaseAdjust;
  const stockInGate = new Promise((resolve) => { releaseStockIn = resolve; });
  const adjustGate = new Promise((resolve) => { releaseAdjust = resolve; });

  api.defaults.adapter = async (config) => {
    requests.push(config);
    const url = config.url ?? '';
    if (url.includes('/inventory/stock-in')) {
      await stockInGate;
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: {
          success: true,
          data: {
            sku: { ...sampleSkus().items[0], stockQuantity: 13 },
            transaction: { ...sampleTransactions().items[0], quantityBefore: 3, quantityChange: 10, quantityAfter: 13 },
            productReopened: false,
          },
        },
      };
    }
    if (url.includes('/inventory/adjustments')) {
      await adjustGate;
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: {
          success: true,
          data: {
            sku: { ...sampleSkus().items[0], stockQuantity: 2 },
            transaction: { ...sampleTransactions().items[0], transactionType: 'ADJUSTMENT', quantityBefore: 3, quantityChange: -1, quantityAfter: 2 },
            productReopened: false,
          },
        },
      };
    }
    if (url.includes('/inventory/transactions')) {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: sampleTransactions() } };
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: sampleSkus() } };
  };

  await renderInventory('ADMIN');
  await settle();

  // 1. Stock-in modal cancel button disables while stockInMutation is pending
  const stockInBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Nhập kho');
  assert.ok(stockInBtn);
  await act(async () => { stockInBtn.click(); });

  let dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog);
  let cancelBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Hủy');
  let submitBtn = dialog.querySelector('button[type="submit"]');
  assert.ok(cancelBtn && submitBtn);
  assert.equal(cancelBtn.disabled, false);

  await act(async () => {
    dialog.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  assert.equal(cancelBtn.disabled, true);
  assert.equal(submitBtn.disabled, true);
  await act(async () => { cancelBtn.click(); });
  assert.ok(document.querySelector('[role="dialog"]'));

  await act(async () => { releaseStockIn(); });
  await settle();
  assert.equal(document.querySelector('[role="dialog"]'), null);

  // 2. Adjustment modal cancel button disables while adjustMutation is pending
  const adjustBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Kiểm kê');
  assert.ok(adjustBtn);
  await act(async () => { adjustBtn.click(); });

  dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog);
  const reasonInput = dialog.querySelector('textarea');
  assert.ok(reasonInput);
  const textareaSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    textareaSetter.call(reasonInput, 'Lệch kiểm kê thực tế');
    reasonInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  });

  cancelBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Hủy');
  submitBtn = dialog.querySelector('button[type="submit"]');
  assert.ok(cancelBtn && submitBtn);
  assert.equal(cancelBtn.disabled, false);

  await act(async () => {
    dialog.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  assert.equal(cancelBtn.disabled, true);
  assert.equal(submitBtn.disabled, true);
  await act(async () => { cancelBtn.click(); });
  assert.ok(document.querySelector('[role="dialog"]'));

  await act(async () => { releaseAdjust(); });
  await settle();
  assert.equal(document.querySelector('[role="dialog"]'), null);
});
