import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Exercises the real URL <-> filter mapping, the Axios request shape and the server-rendered page
// (results, prices, stock badges, empty state with "Xóa bộ lọc") without a browser.
let server, lib, api, ProductSearch, requests;

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  lib = await server.ssrLoadModule('/src/lib/productSearch.ts');
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  ({ ProductSearch } = await server.ssrLoadModule('/src/pages/ProductSearch.tsx'));
});

after(async () => { await server?.close(); });

beforeEach(() => {
  requests = [];
  api.defaults.adapter = async config => {
    requests.push(config);
    const data = config.url === '/products'
      ? { success: true, data: { items: [] }, meta: { page: 0, size: 20, totalElements: 0, totalPages: 0, sort: 'createdAt,desc' } }
      : { success: true, data: [] };
    return { config, data, status: 200, statusText: 'OK', headers: {} };
  };
});

const product = (id, overrides = {}) => ({
  id, name: `Sản phẩm ${id}`, slug: `san-pham-${id}`, categoryId: 1, categoryName: 'CPU', brandId: 2,
  brandName: 'AMD', conditionType: 'NEW_FULLBOX', status: 'ACTIVE', minSalePrice: 9890000, minListPrice: 10990000,
  primaryImageUrl: null, avgRating: 4.5, reviewCount: 3, inStock: true, createdAt: '2026-11-21T09:16:00Z', ...overrides,
});

function render(url, { items = [], totalElements = items.length, categories = [], specs = [], brands = [] } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const filters = lib.parseFilters(new URL(url, 'http://localhost').searchParams);
  client.setQueryData(['catalog', 'products', lib.toQuery(filters).toString()], {
    items, meta: { page: filters.page, size: 20, totalElements, totalPages: Math.ceil(totalElements / 20), sort: filters.sort },
  });
  client.setQueryData(['catalog', 'categories'], categories);
  client.setQueryData(['catalog', 'brands', filters.categoryId], brands);
  client.setQueryData(['catalog', 'spec-attributes', filters.categoryId], specs);
  return renderToString(h(QueryClientProvider, { client },
    h(MemoryRouter, { initialEntries: [url] },
      h(Routes, null, h(Route, { path: '/products', element: h(ProductSearch) })))));
}

test('URL filters round-trip and defaults are omitted', () => {
  const query = 'keyword=RTX+4070&categoryId=2&brandIds=3%2C1&minPrice=1000000&maxPrice=25000000&inStock=true'
    + '&specs%5Bmemory_type%5D=GDDR6X&specs%5Bports%5D=USB-C%2C+HDMI&specs%5Bports%5D=DisplayPort'
    + '&specs%5Bvram%5D=8&specs%5Bvram%5D=16&sort=salePrice%2Casc&page=2';
  const filters = lib.parseFilters(new URLSearchParams(query));
  assert.deepEqual(filters, {
    keyword: 'RTX 4070', categoryId: 2, brandIds: [3, 1], minPrice: 1000000, maxPrice: 25000000, inStock: true,
    specs: { memory_type: ['GDDR6X'], ports: ['USB-C, HDMI', 'DisplayPort'], vram: ['8', '16'] },
    sort: 'salePrice,asc', page: 2,
  });
  assert.equal(lib.toQuery(filters).toString(), query);
  assert.equal(lib.toQuery(lib.EMPTY_FILTERS).toString(), '');
  assert.equal(lib.hasActiveFilters({ ...lib.EMPTY_FILTERS, sort: 'salePrice,desc', page: 3 }), false);
  assert.equal(lib.hasActiveFilters({ ...lib.EMPTY_FILTERS, inStock: true }), true);
});

test('malformed URL values are dropped instead of breaking the page', () => {
  const filters = lib.parseFilters(new URLSearchParams(
    'categoryId=-1&brandIds=1,x,1,0&minPrice=abc&maxPrice=-5&sort=name,asc&page=-3&inStock=yes&specs[socket]=AM5&specs[Bad Key]=x'));
  assert.deepEqual(filters, { ...lib.EMPTY_FILTERS, brandIds: [1] });
  // Specs are category-scoped: without a category they are ignored.
  assert.deepEqual(lib.parseFilters(new URLSearchParams('specs[socket]=AM5')).specs, {});
  // Reversed price range is repaired rather than sent to the API as a 400.
  const swapped = lib.parseFilters(new URLSearchParams('minPrice=9&maxPrice=3'));
  assert.equal(swapped.minPrice, 3);
  assert.equal(swapped.maxPrice, 9);
  assert.deepEqual(lib.toggle([1, 2], 2), [1]);
  assert.deepEqual(lib.toggle([1], 2), [1, 2]);
});

test('search calls the public API with contract parameter names and reads root-level meta', async () => {
  api.defaults.adapter = async config => {
    requests.push(config);
    return { config, status: 200, statusText: 'OK', headers: {}, data: {
      success: true, data: { items: [product(1)] },
      meta: { page: 1, size: 20, totalElements: 21, totalPages: 2, sort: 'salePrice,desc' },
    } };
  };
  const page = await lib.searchProducts({ ...lib.EMPTY_FILTERS, keyword: '7800X3D', categoryId: 1,
    brandIds: [2], specs: { socket: ['AM5', 'LGA1700'] }, sort: 'salePrice,desc', page: 1 });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/products');
  assert.equal(requests[0].headers.get('Authorization'), undefined);
  assert.equal(requests[0].params.toString(),
    'keyword=7800X3D&categoryId=1&brandIds=2&specs%5Bsocket%5D=AM5&specs%5Bsocket%5D=LGA1700&sort=salePrice%2Cdesc&page=1&size=20');
  assert.equal(page.items[0].slug, 'san-pham-1');
  assert.equal(page.meta.totalPages, 2);

  await lib.fetchBrands(3);
  await lib.fetchSpecAttributes(3);
  assert.deepEqual(requests.slice(1).map(r => [r.url, r.params]), [
    ['/brands', { categoryId: 3 }], ['/categories/3/spec-attributes', undefined]]);
});

test('results show price, discount, stock and rating', () => {
  const html = render('/products?keyword=ryzen', {
    items: [product(1), product(2, { inStock: false, minListPrice: 9890000, reviewCount: 0, primaryImageUrl: 'https://img/2.png' })],
  });
  assert.match(html, /2 sản phẩm/);
  assert.match(html, /Sản phẩm 1/);
  assert.match(html, /9\.890\.000/);
  assert.match(html, /line-through[^>]*>10\.990\.000/);
  assert.match(html, /Còn hàng/);
  assert.match(html, /Hết hàng/);
  assert.match(html, /★ 4\.5 \(3\)/);
  assert.match(html, /src="https:\/\/img\/2\.png"/);
  assert.match(html, /Từ khóa:.*ryzen/);
  assert.doesNotMatch(html, /Không tìm thấy sản phẩm phù hợp/);
});

test('empty result explains and offers "Xóa bộ lọc" only when filters are active', () => {
  const filtered = render('/products?keyword=khong-ton-tai&inStock=true');
  assert.match(filtered, /Không tìm thấy sản phẩm phù hợp/);
  assert.match(filtered, /Xóa bộ lọc/);

  const unfiltered = render('/products?sort=salePrice,asc');
  assert.match(unfiltered, /Không tìm thấy sản phẩm phù hợp/);
  assert.doesNotMatch(unfiltered, /Xóa bộ lọc/);
});

test('category filters render facets and keep selections checked', () => {
  const html = render('/products?categoryId=1&brandIds=2&specs%5Bsocket%5D=AM5&sort=salePrice%2Casc', {
    items: [product(1)],
    categories: [{ id: 1, parentId: null, name: 'CPU', slug: 'cpu', description: null },
      { id: 4, parentId: 1, name: 'CPU Tray', slug: 'cpu-tray', description: null }],
    brands: [{ id: 2, name: 'AMD', slug: 'amd', logoUrl: null, productCount: 5 }],
    specs: [{ id: 9, code: 'socket', name: 'Socket', unit: null, dataType: 'TEXT', displayOrder: 1, minValue: null,
      maxValue: null, options: [{ value: 'AM5', label: 'AM5', productCount: 3 }, { value: 'LGA1700', label: 'LGA1700', productCount: 2 }] }],
  });
  assert.match(html, /<h1[^>]*>CPU<\/h1>/);
  assert.match(html, /CPU Tray/);
  assert.match(html, /<input type="checkbox" checked=""[^>]*\/><span>AMD<\/span>/);
  assert.match(html, /<input type="checkbox" checked=""[^>]*\/><span>AM5<\/span>/);
  assert.match(html, /<input type="checkbox"[^>]*\/><span>LGA1700<\/span>/);
  assert.doesNotMatch(html, /checked=""[^>]*\/><span>LGA1700/);
  assert.match(html, /Sắp xếp theo/);
  assert.match(html, /Sắp xếp theo: Từ thấp đến cao/);
  assert.equal(lib.parseFilters(new URLSearchParams('sort=soldCount,desc')).sort, 'soldCount,desc');
  assert.equal(lib.parseFilters(new URLSearchParams('sort=avgRating,desc')).sort, 'avgRating,desc');
});

test('pagination and out-of-range pages', () => {
  const items = Array.from({ length: 20 }, (_, i) => product(i + 1));
  const first = render('/products', { items, totalElements: 45 });
  assert.match(first, /Trang <!-- -->1<!-- --> \/ <!-- -->3/);

  const beyond = render('/products?page=9', { items: [], totalElements: 45 });
  assert.match(beyond, /Trang này không còn sản phẩm/);
  assert.match(beyond, /Về trang cuối/);
  assert.doesNotMatch(beyond, /Không tìm thấy sản phẩm phù hợp/);
});
