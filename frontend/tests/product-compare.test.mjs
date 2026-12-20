import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h, act } from 'react';
import { JSDOM } from 'jsdom';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent,
});
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

let server, lib, compareStore, api, ProductCompare, CompareBar, requests, root;

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  lib = await server.ssrLoadModule('/src/lib/productSearch.ts');
  compareStore = await server.ssrLoadModule('/src/lib/compareStore.ts');
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  ({ ProductCompare } = await server.ssrLoadModule('/src/pages/ProductCompare.tsx'));
  ({ CompareBar } = await server.ssrLoadModule('/src/components/CompareBar.tsx'));
});

after(async () => {
  if (root) {
    await act(async () => { root.unmount(); });
  }
  await server?.close();
});

beforeEach(async () => {
  if (root) {
    await act(async () => { root.unmount(); });
    root = null;
  }
  document.getElementById('root').innerHTML = '';
  requests = [];
  window.localStorage.clear();
  await compareStore.clearCompareItems();
  api.defaults.adapter = async config => {
    requests.push(config);
    return { config, data: { success: true, data: {} }, status: 200, statusText: 'OK', headers: {} };
  };
});

async function mount(element) {
  root = createRoot(document.getElementById('root'));
  await act(async () => { root.render(element); });
}

const flush = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });

const item = (id, categoryId = 1, categoryName = 'RAM') => ({
  id,
  name: `Sản phẩm ${id}`,
  slug: `san-pham-${id}`,
  categoryId,
  categoryName,
  brandName: 'Kingston',
  primaryImageUrl: null,
  minSalePrice: 1500000,
  inStock: true,
});

const comparePayload = () => ({
  categoryId: 1,
  categoryName: 'CPU',
  products: [
    {
      id: 1,
      name: 'AMD Ryzen 7 7800X3D',
      slug: 'amd-ryzen-7-7800x3d',
      brandId: 2,
      brandName: 'AMD',
      conditionType: 'NEW_FULLBOX',
      warrantyMonths: 36,
      avgRating: 4.9,
      reviewCount: 12,
      primaryImageUrl: null,
      inStock: true,
      variants: [
        {
          id: 10, sku: 'AMD-7800X3D-BOX', variantName: 'Box', listPrice: 10990000,
          salePrice: 9890000, stockQuantity: 1, lowStockThreshold: 2, active: true,
        },
        {
          id: 11, sku: 'AMD-7800X3D-TRAY', variantName: 'Tray', listPrice: 9500000,
          salePrice: 9190000, stockQuantity: 3, lowStockThreshold: 2, active: true,
        },
      ],
      specifications: [
        { id: 1, variantId: null, specAttributeId: 5, attributeName: 'Socket', attributeCode: 'socket', unit: null, valueText: 'AM5', valueNumber: null },
        { id: 2, variantId: null, specAttributeId: 6, attributeName: 'Kiến trúc', attributeCode: 'arch', unit: null, valueText: 'x86_64', valueNumber: null },
      ],
    },
    {
      id: 2,
      name: 'Intel Core i7-14700K',
      slug: 'intel-core-i7-14700k',
      brandId: 3,
      brandName: 'Intel',
      conditionType: 'NEW_FULLBOX',
      warrantyMonths: 36,
      avgRating: 4.8,
      reviewCount: 8,
      primaryImageUrl: null,
      inStock: false,
      variants: [{
        id: 20, sku: 'INT-14700K', variantName: 'Box', listPrice: 11200000,
        salePrice: 10490000, stockQuantity: 0, lowStockThreshold: 2, active: true,
      }],
      specifications: [
        { id: 3, variantId: null, specAttributeId: 5, attributeName: 'Socket', attributeCode: 'socket', unit: null, valueText: 'LGA1700', valueNumber: null },
        { id: 4, variantId: null, specAttributeId: 6, attributeName: 'Kiến trúc', attributeCode: 'arch', unit: null, valueText: 'X86_64', valueNumber: null },
      ],
    },
  ],
  attributes: [
    { specAttributeId: 5, code: 'socket', name: 'Socket', unit: null, displayOrder: 1 },
    { specAttributeId: 6, code: 'arch', name: 'Kiến trúc', unit: null, displayOrder: 2 },
  ],
});

test('compareStore allows 2-4 same-category items and blocks different category or > 4 items', async () => {
  assert.equal((await compareStore.toggleCompareItem(item(1, 10, 'RAM'))).ok, true);
  assert.equal((await compareStore.toggleCompareItem(item(2, 10, 'RAM'))).ok, true);

  const diff = await compareStore.toggleCompareItem(item(3, 20, 'Case'));
  assert.equal(diff.ok, false);
  assert.match(diff.error, /cùng danh mục/);
  assert.match(diff.error, /RAM/);
  assert.match(diff.error, /Case/);
  assert.equal(compareStore.getCompareSnapshot().items.length, 2);

  assert.equal((await compareStore.toggleCompareItem(item(4, 10, 'RAM'))).ok, true);
  assert.equal((await compareStore.toggleCompareItem(item(5, 10, 'RAM'))).ok, true);
  const fifth = await compareStore.toggleCompareItem(item(6, 10, 'RAM'));
  assert.equal(fifth.ok, false);
  assert.match(fifth.error, /tối đa 4/);
  assert.equal(compareStore.getCompareSnapshot().items.length, 4);

  await compareStore.removeCompareItem(2);
  assert.equal(compareStore.getCompareSnapshot().items.length, 3);
});

test('replaceCompareItems replaces stored category A with incoming category B', async () => {
  await compareStore.toggleCompareItem(item(1, 10, 'RAM'));
  await compareStore.toggleCompareItem(item(2, 10, 'RAM'));

  await compareStore.replaceCompareItems([item(3, 20, 'Case'), item(4, 20, 'Case')]);
  const snapshot = compareStore.getCompareSnapshot().items;
  assert.deepEqual(snapshot.map(i => i.id), [3, 4]);
  assert.deepEqual(snapshot.map(i => i.categoryId), [20, 20]);
  assert.equal(window.localStorage.getItem('soopi_compare_lock'), null);
});

test('concurrent toggleCompareItem calls and cross-tab lock contention preserve both items', async () => {
  const results = await Promise.all([
    compareStore.toggleCompareItem(item(10, 1, 'CPU')),
    compareStore.toggleCompareItem(item(11, 1, 'CPU')),
  ]);
  assert.deepEqual(results.map(r => r.ok), [true, true]);
  let stored = JSON.parse(window.localStorage.getItem('soopi_compare_items'));
  assert.deepEqual(stored.map(i => i.id), [10, 11]);
  assert.equal(window.localStorage.getItem('soopi_compare_lock'), null);

  // Simulate another tab holding the Lamport lock while writing item 20, then releasing.
  await compareStore.clearCompareItems();
  const otherOwner = 'other-tab-owner';
  window.localStorage.setItem(
    'soopi_compare_lock',
    JSON.stringify({ owner: otherOwner, expiresAt: Date.now() + 2000 }),
  );
  const pendingAdd = compareStore.toggleCompareItem(item(21, 1, 'CPU'));
  await new Promise(r => setTimeout(r, 30));
  // Our call must still be waiting while the other tab holds the lock.
  assert.equal(window.localStorage.getItem('soopi_compare_items'), JSON.stringify([]));
  window.localStorage.setItem('soopi_compare_items', JSON.stringify([item(20, 1, 'CPU')]));
  window.localStorage.removeItem('soopi_compare_lock');

  assert.equal((await pendingAdd).ok, true);
  stored = JSON.parse(window.localStorage.getItem('soopi_compare_items'));
  assert.deepEqual(stored.map(i => i.id), [20, 21]);
  assert.equal(window.localStorage.getItem('soopi_compare_lock'), null);
});

test('compareStore emits error and returns { ok: false } when lock acquisition fails (blocked storage)', async () => {
  const originalSetItem = window.Storage.prototype.setItem;
  window.Storage.prototype.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  try {
    const res = await compareStore.toggleCompareItem(item(30, 1, 'CPU'));
    assert.equal(res.ok, false);
    assert.match(res.error, /Không thể đồng bộ danh sách so sánh/);
    assert.equal(compareStore.getCompareSnapshot().error, res.error);

    // Other mutations should also handle lock failure gracefully without rejecting
    await compareStore.removeCompareItem(30);
    await compareStore.clearCompareItems();
    await compareStore.replaceCompareItems([item(31, 1, 'CPU')]);
    assert.match(compareStore.getCompareSnapshot().error, /Không thể đồng bộ danh sách so sánh/);
  } finally {
    window.Storage.prototype.setItem = originalSetItem;
  }
});

test('fetchCompareProducts calls public /products/compare endpoint without auth', async () => {
  api.defaults.adapter = async config => {
    requests.push(config);
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: { success: true, data: { categoryId: 1, categoryName: 'CPU', products: [], attributes: [] } },
    };
  };

  await lib.fetchCompareProducts([1, 2]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/products/compare');
  assert.deepEqual(requests[0].params, { ids: '1,2' });
  assert.equal(requests[0].headers.get('Authorization'), undefined);
});

test('ProductCompare interactive flows: diff toggle, SKU switch, and remove', async () => {
  const payload = comparePayload();
  api.defaults.adapter = async config => {
    requests.push(config);
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: payload } };
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['catalog', 'product-compare', '1,2'], payload);

  await mount(
    h(QueryClientProvider, { client },
      h(MemoryRouter, { initialEntries: ['/compare?ids=1,2'] },
        h(Routes, null, h(Route, { path: '/compare', element: h(ProductCompare) })))),
  );

  const rootEl = document.getElementById('root');
  assert.match(rootEl.textContent, /Socket/);
  assert.match(rootEl.textContent, /Kiến trúc/);

  // Toggle "Chỉ hiện điểm khác biệt"
  const diffCheckbox = rootEl.querySelector('input[type="checkbox"]');
  await act(async () => { diffCheckbox.click(); });
  assert.match(rootEl.textContent, /Socket/);
  assert.doesNotMatch(rootEl.textContent, /Kiến trúc/);

  // Switch SKU select to Tray (11) -> price updates to 9.190.000
  const select = rootEl.querySelector('select');
  await act(async () => {
    select.value = '11';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.match(rootEl.textContent, /9\.190\.000/);

  // Remove 1 product -> drops to < 2 prompt
  const removeBtn = rootEl.querySelector('button[aria-label*="Xóa Intel Core i7-14700K"]');
  await act(async () => { removeBtn.click(); });
  await flush();
  assert.match(rootEl.textContent, /Chọn sản phẩm để so sánh/);
});

test('ProductCompare handles invalid URL params and API errors with retry/clear actions', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await compareStore.toggleCompareItem(item(1, 1, 'CPU'));
  await compareStore.toggleCompareItem(item(2, 1, 'CPU'));

  await mount(
    h(QueryClientProvider, { client },
      h(MemoryRouter, { initialEntries: ['/compare?ids=abc'] },
        h(Routes, null, h(Route, { path: '/compare', element: h(ProductCompare) })))),
  );
  const rootEl = document.getElementById('root');
  assert.match(rootEl.querySelector('[role="alert"]').textContent, /không hợp lệ/);
  assert.match(rootEl.textContent, /Xóa danh sách so sánh/);

  await act(async () => { root.unmount(); root = null; });
  api.defaults.adapter = async () => {
    const err = new Error('Not found');
    err.isAxiosError = true;
    err.response = { status: 404, data: { error: { message: 'Không tìm thấy sản phẩm' } } };
    throw err;
  };
  await mount(
    h(QueryClientProvider, { client },
      h(MemoryRouter, { initialEntries: ['/compare?ids=1,999'] },
        h(Routes, null, h(Route, { path: '/compare', element: h(ProductCompare) })))),
  );
  await flush();
  assert.ok(rootEl.querySelector('[role="alert"]'));
  assert.match(rootEl.textContent, /Thử lại/);
  assert.match(rootEl.textContent, /Xóa danh sách so sánh/);
});

test('CompareBar renders category mismatch alert', async () => {
  await compareStore.toggleCompareItem(item(1, 10, 'RAM'));
  await compareStore.toggleCompareItem(item(2, 20, 'Case'));

  await mount(
    h(MemoryRouter, { initialEntries: ['/products'] }, h(CompareBar)),
  );
  const rootEl = document.getElementById('root');
  assert.match(rootEl.querySelector('[role="alert"]').textContent, /cùng danh mục/);
});

test('compareStore requires same accessoryType when comparing Phụ kiện products', async () => {
  const kb1 = { ...item(101, 9, 'Phụ kiện'), accessoryType: 'Bàn phím cơ' };
  const kb2 = { ...item(102, 9, 'Phụ kiện'), accessoryType: 'Bàn phím cơ' };
  const mouse = { ...item(103, 9, 'Phụ kiện'), accessoryType: 'Chuột gaming' };
  const untyped1 = { ...item(104, 9, 'Phụ kiện'), accessoryType: null };
  const untyped2 = { ...item(105, 9, 'Phụ kiện'), accessoryType: null };

  assert.equal((await compareStore.toggleCompareItem(kb1)).ok, true);
  const mismatch = await compareStore.toggleCompareItem(mouse);
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.error, /phụ kiện cùng loại/i);
  assert.equal(compareStore.getCompareSnapshot().items.length, 1);

  const oneMissing = await compareStore.toggleCompareItem(untyped1);
  assert.equal(oneMissing.ok, false);
  assert.match(oneMissing.error, /phụ kiện cùng loại/i);
  assert.equal(compareStore.getCompareSnapshot().items.length, 1);

  assert.equal((await compareStore.toggleCompareItem(kb2)).ok, true);
  assert.equal(compareStore.getCompareSnapshot().items.length, 2);

  await compareStore.clearCompareItems();
  assert.equal((await compareStore.toggleCompareItem(untyped1)).ok, true);
  const bothMissing = await compareStore.toggleCompareItem(untyped2);
  assert.equal(bothMissing.ok, false);
  assert.match(bothMissing.error, /phụ kiện cùng loại/i);
  assert.equal(compareStore.getCompareSnapshot().items.length, 1);
});
