import assert from 'node:assert/strict';
import { before, after, beforeEach, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { createElement as h, act } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let dom, server, createRoot, root, client, api, AuthContext, Reference, Editor, Products, catalogRequest;
let requests, product, variants, specs, images, rejectVariant, rejectAttributes;
const category = { id: 10, parentId: null, name: 'CPU', slug: 'cpu', description: '', active: true };
const brand = { id: 20, name: 'Intel', slug: 'intel', logoUrl: null, active: true };
const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); }); };
const waitFor = async predicate => {
  for (let i = 0; i < 60; i++) { if (predicate()) return; await settle(); }
  assert.ok(predicate(), 'Expected UI condition was not reached');
};
const button = (text, scope = document) => [...scope.querySelectorAll('button')].find(item => item.textContent === text);
const click = async element => { assert.ok(element); await act(async () => element.click()); await settle(); };
const setValue = async (element, value) => {
  assert.ok(element);
  await act(async () => {
    const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value');
    descriptor.set.call(element, value);
    element.dispatchEvent(new window.Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const field = (form, label) => [...form.querySelectorAll('label')].find(item => item.textContent.startsWith(label))?.querySelector('input,select,textarea');

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173' });
  globalThis.window = dom.window; globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  ({ createRoot } = await import('react-dom/client'));
  server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
    envDir: false, server: { middlewareMode: true }, plugins: [{
      name: 'catalog-test-session', enforce: 'pre',
      transform(code, id) {
        if (id.replaceAll('\\', '/').endsWith('/hooks/useCatalog.ts')) return code.replace("from '@clerk/react'", "from 'virtual:catalog-session'");
      },
      resolveId(id) { if (id === 'virtual:catalog-session') return '\0' + id; },
      load(id) { if (id === '\0virtual:catalog-session') return "export const useAuth = () => ({ sessionId: 'test-session' });"; },
    }] });
  ({ AdminCatalogReference: Reference } = await server.ssrLoadModule('/src/pages/AdminCatalogReference.tsx'));
  ({ AdminProductEditor: Editor } = await server.ssrLoadModule('/src/pages/AdminProductEditor.tsx'));
  ({ AdminProducts: Products } = await server.ssrLoadModule('/src/pages/AdminProducts.tsx'));
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  ({ catalogRequest } = await server.ssrLoadModule('/src/lib/catalog.ts'));
});
beforeEach(() => {
  requests = []; specs = []; images = []; rejectVariant = false; rejectAttributes = false;
  product = { id: 1, categoryId: 10, brandId: 20, name: 'CPU Box', slug: 'cpu-box', description: '', warrantyMonths: 36, conditionType: 'NEW_FULLBOX', status: 'INACTIVE', avgRating: 0, reviewCount: 0 };
  variants = [{ id: 2, productId: 1, sku: 'CPU-001', variantName: 'Box', listPrice: 100, salePrice: 90, stockQuantity: 7, lowStockThreshold: 5, active: false }];
  window.confirm = () => true;
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  root = createRoot(document.getElementById('root'));
  api.defaults.adapter = async config => {
    requests.push(config);
    assert.equal(config.headers.get('Authorization'), 'Bearer catalog-token');
    const path = config.url.split('?')[0];
    const data = config.data ? JSON.parse(config.data) : undefined;
    let result;
    if (path === '/admin/categories') result = config.method === 'get' ? [category] : { ...data, id: 10 };
    else if (path === '/admin/brands') result = [brand];
    else if (path === '/admin/categories/10/attributes') {
      if (rejectAttributes) throw { isAxiosError: true, config, response: { status: 503 } };
      result = [{ id: 30, categoryId: 10, name: 'Số nhân', code: 'cores', unit: '', dataType: 'NUMBER', filterable: true, displayOrder: 0 }];
    }
    else if (path === '/admin/products' && config.method === 'get') result = { items: [product], page: 0, size: 20, totalElements: 1, totalPages: 1 };
    else if (path === '/admin/products' && config.method === 'post') result = product = { ...product, ...data };
    else if (path === '/admin/products/1') {
      if (config.method === 'put') product = { ...product, ...data };
      result = config.method === 'get' ? { product, variants, specifications: specs, images } : product;
    } else if (path.includes('/variants')) {
      if (rejectVariant) throw { isAxiosError: true, config, response: { status: 409, data: { error: { code: 'CATALOG_DUPLICATE_SKU' } } } };
      variants = [{ ...variants[0], ...data }]; result = variants[0];
    } else if (path.endsWith('/specifications')) result = specs = data.items;
    else if (path.endsWith('/images')) result = images = data.items;
    else result = null;
    return { config, data: { success: true, data: result }, status: 200, statusText: 'OK', headers: {} };
  };
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); });
after(async () => { await server?.close(); dom?.window.close(); });
async function mount(path, element, route = path) {
  await act(async () => root.render(h(QueryClientProvider, { client }, h(AuthContext.Provider,
    { value: { isAdmin: true, getToken: async () => 'catalog-token' } },
    h(MemoryRouter, { initialEntries: [path] }, h(Routes, null,
      h(Route, { path: route, element }), h(Route, { path: '/admin/products/:id', element: h(Editor) })))))));
  await settle();
}

test('creates a category with normal form fields', async () => {
  await mount('/admin/categories', h(Reference, { kind: 'categories' }));
  await waitFor(() => document.body.textContent.includes('Thêm danh mục'));
  const form = document.querySelector('form');
  await setValue(field(form, 'Tên'), 'GPU'); await setValue(field(form, 'Đường dẫn'), 'gpu');
  await click(button('Lưu thay đổi', form));
  await waitFor(() => requests.some(item => item.method === 'post'));
  const body = JSON.parse(requests.find(item => item.method === 'post').data);
  assert.equal(body.name, 'GPU'); assert.equal(body.slug, 'gpu'); assert.equal(body.parentId, null);
});

test('admin list includes hidden products and filters them', async () => {
  await mount('/admin/products', h(Products));
  await waitFor(() => document.body.textContent.includes('CPU Box'));
  assert.match(document.body.textContent, /Đã ẩn/);
  await setValue(field(document.querySelector('form'), 'Trạng thái'), 'INACTIVE'); await settle();
  assert.ok(requests.some(item => item.url.includes('status=INACTIVE')));
});

test('creates a product with numeric category and brand IDs', async () => {
  await mount('/admin/products/new', h(Editor));
  await waitFor(() => button('Lưu thay đổi') && !button('Lưu thay đổi').disabled);
  const form = document.querySelector('form');
  await setValue(field(form, 'Tên sản phẩm'), 'New CPU'); await setValue(field(form, 'Đường dẫn'), 'new-cpu');
  await setValue(field(form, 'Danh mục'), '10'); await setValue(field(form, 'Thương hiệu'), '20');
  await click(button('Lưu thay đổi', form));
  await waitFor(() => requests.some(item => item.method === 'post'));
  const body = JSON.parse(requests.find(item => item.method === 'post').data);
  assert.equal(body.categoryId, 10); assert.equal(body.brandId, 20); assert.equal(body.status, 'INACTIVE');
});

test('restores hidden SKU without sending stock and shows duplicate SKU errors', async () => {
  await mount('/admin/products/1', h(Editor), '/admin/products/:id');
  await waitFor(() => button('Sửa SKU'));
  await click(button('Sửa SKU'));
  const form = document.querySelector('form[aria-label="Sửa SKU"]');
  await click(field(form, 'SKU hoạt động'));
  await click(button('Lưu thay đổi', form));
  await waitFor(() => requests.some(item => item.method === 'put' && item.url.includes('/variants/')));
  const body = JSON.parse(requests.find(item => item.method === 'put' && item.url.includes('/variants/')).data);
  assert.equal(body.active, true); assert.equal('stockQuantity' in body, false);
  rejectVariant = true; await click(button('Sửa SKU'));
  await click(button('Lưu thay đổi', document.querySelector('form[aria-label="Sửa SKU"]')));
  await waitFor(() => document.body.textContent.includes('Mã SKU đã tồn tại'));
});

test('saves typed specs and an HTTPS primary image', async () => {
  await mount('/admin/products/1', h(Editor), '/admin/products/:id');
  await waitFor(() => button('Thêm thông số') && !button('Thêm thông số').disabled);
  await click(button('Thêm thông số'));
  const specForm = document.querySelector('form[aria-label="Thông số kỹ thuật"]');
  await setValue(field(specForm, 'Thuộc tính'), '30'); await setValue(field(specForm, 'Giá trị'), '8');
  await click(button('Lưu thông số')); await waitFor(() => specs.length === 1);
  assert.equal(specs[0].specAttributeId, 30); assert.equal(specs[0].valueText, '8');
  await click(button('Thêm ảnh'));
  const imageForm = document.querySelector('form[aria-label="Ảnh sản phẩm"]');
  await setValue(field(imageForm, 'Địa chỉ ảnh'), 'https://example.com/cpu.png');
  await click(button('Lưu ảnh')); await waitFor(() => images.length === 1);
  assert.equal(images[0].primaryImage, true); assert.equal(images[0].variantId, null);
});

test('canceling hide sends no DELETE and requests without token are stopped', async () => {
  await mount('/admin/categories', h(Reference, { kind: 'categories' }));
  await waitFor(() => button('Ẩn')); window.confirm = () => false; await click(button('Ẩn'));
  assert.equal(requests.some(item => item.method === 'delete'), false);
  const count = requests.length;
  await assert.rejects(catalogRequest(async () => null, 'POST', '/products', {}));
  assert.equal(requests.length, count);
});

test('retrying the attribute load never submits the specifications form', async () => {
  rejectAttributes = true;
  await mount('/admin/products/1', h(Editor), '/admin/products/:id');
  await waitFor(() => button('Thử lại'));
  rejectAttributes = false;
  await click(button('Thử lại'));
  await waitFor(() => button('Thêm thông số') && !button('Thêm thông số').disabled);
  assert.equal(requests.some(item => item.method === 'put'), false);
});
