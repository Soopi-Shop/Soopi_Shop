import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let server, lib, compareStore, api, ProductCompare, requests;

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
});

after(async () => { await server?.close(); });

beforeEach(() => {
  requests = [];
  compareStore.clearCompareItems();
  api.defaults.adapter = async config => {
    requests.push(config);
    return { config, data: { success: true, data: {} }, status: 200, statusText: 'OK', headers: {} };
  };
});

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

test('compareStore allows 2-4 same-category items and blocks different category or > 4 items', () => {
  assert.equal(compareStore.toggleCompareItem(item(1, 10, 'RAM')).ok, true);
  assert.equal(compareStore.toggleCompareItem(item(2, 10, 'RAM')).ok, true);

  // Different category (e.g. RAM vs Case) must be blocked with clear error
  const diff = compareStore.toggleCompareItem(item(3, 20, 'Case'));
  assert.equal(diff.ok, false);
  assert.match(diff.error, /cùng danh mục/);
  assert.match(diff.error, /RAM/);
  assert.match(diff.error, /Case/);
  assert.equal(compareStore.getCompareSnapshot().items.length, 2);

  // Up to 4 items allowed, 5th blocked
  assert.equal(compareStore.toggleCompareItem(item(4, 10, 'RAM')).ok, true);
  assert.equal(compareStore.toggleCompareItem(item(5, 10, 'RAM')).ok, true);
  const fifth = compareStore.toggleCompareItem(item(6, 10, 'RAM'));
  assert.equal(fifth.ok, false);
  assert.match(fifth.error, /tối đa 4/);
  assert.equal(compareStore.getCompareSnapshot().items.length, 4);

  // Removing works
  compareStore.removeCompareItem(2);
  assert.equal(compareStore.getCompareSnapshot().items.length, 3);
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

test('ProductCompare renders comparison table with price, brand, stock, specs, and quick add-to-cart', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['catalog', 'product-compare', '1,2'], {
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
        variants: [{
          id: 10, sku: 'AMD-7800X3D', variantName: 'Box', listPrice: 10990000,
          salePrice: 9890000, stockQuantity: 5, lowStockThreshold: 2, active: true,
        }],
        specifications: [{
          id: 0, variantId: null, specAttributeId: 5, attributeName: 'Socket',
          attributeCode: 'socket', unit: null, valueText: 'AM5', valueNumber: null,
        }],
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
        specifications: [{
          id: 0, variantId: null, specAttributeId: 5, attributeName: 'Socket',
          attributeCode: 'socket', unit: null, valueText: 'LGA1700', valueNumber: null,
        }],
      },
    ],
    attributes: [{ specAttributeId: 5, code: 'socket', name: 'Socket', unit: null, displayOrder: 1 }],
  });

  const html = renderToString(
    h(QueryClientProvider, { client },
      h(MemoryRouter, { initialEntries: ['/compare?ids=1,2'] },
        h(Routes, null, h(Route, { path: '/compare', element: h(ProductCompare) })))),
  );

  assert.match(html, /So sánh CPU \(2 sản phẩm\)/);
  assert.match(html, /AMD Ryzen 7 7800X3D/);
  assert.match(html, /Intel Core i7-14700K/);
  assert.match(html, /9\.890\.000/);
  assert.match(html, /10\.490\.000/);
  assert.match(html, /Còn hàng \(5\)/);
  assert.match(html, /Hết hàng/);
  assert.match(html, /Socket/);
  assert.match(html, /AM5/);
  assert.match(html, /LGA1700/);
  assert.match(html, /Thêm vào giỏ/);

  const emptyHtml = renderToString(
    h(QueryClientProvider, { client },
      h(MemoryRouter, { initialEntries: ['/compare'] },
        h(Routes, null, h(Route, { path: '/compare', element: h(ProductCompare) })))),
  );
  assert.match(emptyHtml, /Chọn sản phẩm để so sánh/);
});
