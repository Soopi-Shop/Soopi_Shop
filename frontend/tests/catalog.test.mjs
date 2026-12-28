import assert from 'node:assert/strict';
import { before, after, beforeEach, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { createElement as h, act } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let dom, server, createRoot, root, client, api, AuthContext, Reference, Editor, Products, ToastViewport, clearToasts, catalogRequest, uploadCatalogImage, uploadCatalogImages, catalogError, formatPrice;
let requests, category, brand, attributesList, product, variants, specs, images, rejectVariant, rejectAttributes, rejectDelete, rejectSave, uploadHandler;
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
const comboboxTrigger = (labelText, scope = document) =>
  [...scope.querySelectorAll('button[role="combobox"]')].find(btn => {
    const labelledBy = btn.getAttribute('aria-labelledby');
    const labelEl = labelledBy ? document.getElementById(labelledBy) : null;
    return labelEl?.textContent.trim().startsWith(labelText);
  });
const openComboboxOptions = async (labelText, scope = document) => {
  const trigger = comboboxTrigger(labelText, scope);
  assert.ok(trigger, `Combobox "${labelText}" not found`);
  await click(trigger);
  const listboxId = trigger.getAttribute('aria-controls');
  const listbox = listboxId ? document.getElementById(listboxId) : null;
  assert.ok(listbox, `Listbox for "${labelText}" not found`);
  return [...listbox.querySelectorAll('[role="option"]')];
};
const selectComboboxOption = async (labelText, optionLabel, scope = document) => {
  const options = await openComboboxOptions(labelText, scope);
  const option = options.find(el => el.textContent.trim() === optionLabel);
  assert.ok(option, `Option "${optionLabel}" not found in "${labelText}"`);
  await click(option);
};

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173' });
  globalThis.window = dom.window; globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement; globalThis.Node = dom.window.Node;
  globalThis.FormData = dom.window.FormData; globalThis.File = dom.window.File;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no native modal implementation; exercise the dialog lifecycle.
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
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
  ({ ToastViewport } = await server.ssrLoadModule('/src/components/ToastViewport.tsx'));
  ({ clearToasts } = await server.ssrLoadModule('/src/lib/toast.ts'));
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  ({ catalogRequest, uploadCatalogImage, uploadCatalogImages, catalogError } = await server.ssrLoadModule('/src/lib/catalog.ts'));
  ({ formatPrice } = await server.ssrLoadModule('/src/lib/productSearch.ts'));
});
beforeEach(() => {
  requests = []; specs = []; images = []; rejectVariant = false; rejectAttributes = false; rejectDelete = false; rejectSave = false; uploadHandler = null;
  category = { id: 10, parentId: null, name: 'CPU', slug: 'cpu', description: '', active: true };
  brand = { id: 20, name: 'Intel', slug: 'intel', logoUrl: null, active: true };
  attributesList = [
    { id: 30, categoryId: 10, name: 'Số nhân', code: 'cores', unit: '', dataType: 'NUMBER', filterable: true, displayOrder: 0 },
    { id: 31, categoryId: 10, name: 'Hỗ trợ ép xung', code: 'overclock', unit: null, dataType: 'BOOLEAN', filterable: true, displayOrder: 1 },
  ];
  product = { id: 1, categoryId: 10, brandId: 20, name: 'CPU Box', slug: 'cpu-box', description: '', warrantyMonths: 36, conditionType: 'NEW_FULLBOX', status: 'INACTIVE', avgRating: 0, reviewCount: 0 };
  variants = [{ id: 2, productId: 1, sku: 'CPU-001', variantName: 'Box', listPrice: 100, salePrice: 90, stockQuantity: 7, lowStockThreshold: 5, active: false }];
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  root = createRoot(document.getElementById('root'));
  api.defaults.adapter = async config => {
    requests.push(config);
    assert.equal(config.headers.get('Authorization'), 'Bearer catalog-token');
    const path = config.url.split('?')[0];
    if (path === '/admin/images' && config.method === 'post') {
      if (uploadHandler) return uploadHandler(config);
      assert.equal(config.data instanceof FormData, true);
      const uploadedFile = config.data.get('file');
      const fileName = uploadedFile && typeof uploadedFile === 'object' && 'name' in uploadedFile ? uploadedFile.name : 'image.png';
      return { config, data: { success: true, data: { url: `https://cdn.example.com/${fileName}` } }, status: 200, statusText: 'OK', headers: {} };
    }
    const data = typeof config.data === 'string' && config.data ? JSON.parse(config.data) : undefined;
    if (config.method === 'delete' && rejectDelete) {
      throw typeof rejectDelete === 'object'
        ? { isAxiosError: true, config, ...rejectDelete }
        : { isAxiosError: true, config, response: { status: 500 } };
    }
    if ((config.method === 'post' || config.method === 'put') && rejectSave) {
      throw typeof rejectSave === 'object'
        ? { isAxiosError: true, config, ...rejectSave }
        : { isAxiosError: true, config, response: { status: 409, data: { error: { code: 'CATALOG_DUPLICATE_VALUE' } } } };
    }
    let result;
    if (path === '/admin/categories') result = config.method === 'get' ? [category] : { ...data, id: 10 };
    else if (path === '/admin/categories/10') {
      if (config.method === 'put') { category = { ...category, ...data }; result = category; }
      else if (config.method === 'delete') { category = { ...category, active: false }; result = category; }
    }
    else if (path === '/admin/brands') result = config.method === 'get' ? [brand] : { ...data, id: 20 };
    else if (path === '/admin/brands/20') {
      if (config.method === 'put') { brand = { ...brand, ...data }; result = brand; }
      else if (config.method === 'delete') { brand = { ...brand, active: false }; result = brand; }
    }
    else if (path === '/admin/categories/10/attributes') {
      if (rejectAttributes) throw { isAxiosError: true, config, response: { status: 503 } };
      if (config.method === 'post') {
        const created = { ...data, id: 32, categoryId: 10 };
        attributesList = [...attributesList, created];
        result = created;
      } else {
        result = attributesList;
      }
    }
    else if (path.startsWith('/admin/categories/10/attributes/')) {
      const attrId = Number(path.split('/').pop());
      if (config.method === 'put') {
        attributesList = attributesList.map(item => (item.id === attrId ? { ...item, ...data } : item));
        result = attributesList.find(item => item.id === attrId) ?? null;
      } else if (config.method === 'delete') {
        attributesList = attributesList.filter(item => item.id !== attrId);
        result = null;
      }
    }
    else if (path === '/admin/products' && config.method === 'get') result = { items: [product], page: 0, size: 20, totalElements: 1, totalPages: 1 };
    else if (path === '/admin/products' && config.method === 'post') result = product = { ...product, ...data };
    else if (path === '/admin/products/1') {
      if (config.method === 'put') product = { ...product, ...data };
      else if (config.method === 'delete') product = { ...product, status: 'INACTIVE' };
      result = config.method === 'get' ? { product, variants, specifications: specs, images } : product;
    } else if (path.includes('/variants')) {
      if (rejectVariant) throw { isAxiosError: true, config, response: { status: 409, data: { error: { code: 'CATALOG_DUPLICATE_SKU' } } } };
      if (config.method === 'delete') variants = [{ ...variants[0], active: false }];
      else variants = [{ ...variants[0], ...data }];
      result = variants[0];
    } else if (path.endsWith('/specifications')) result = specs = data.items;
    else if (path.endsWith('/images')) result = images = [...data.items].sort((a, b) => a.sortOrder - b.sortOrder);
    else result = null;
    return { config, data: { success: true, data: result }, status: 200, statusText: 'OK', headers: {} };
  };
});
afterEach(async () => { await act(async () => root.unmount()); clearToasts(); client.clear(); });
after(async () => { await server?.close(); dom?.window.close(); });
async function mount(path, element, route = path) {
  await act(async () => root.render(h(QueryClientProvider, { client }, h(AuthContext.Provider,
    { value: { isAdmin: true, getToken: async () => 'catalog-token' } },
    h(MemoryRouter, { initialEntries: [path] }, h(ToastViewport), h(Routes, null,
      h(Route, { path: route, element }), h(Route, { path: '/admin/products/:id', element: h(Editor) })))))));
  await settle();
}

test('creates a category with normal form fields', async () => {
  await mount('/admin/categories', h(Reference, { kind: 'categories' }));
  await waitFor(() => document.querySelector('tbody tr') && button('Thêm danh mục'));
  assert.equal(document.querySelector('dialog'), null);
  await click(button('Thêm danh mục'));
  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.equal(dialog.textContent.includes('(slug)'), false);
  const form = dialog.querySelector('form');
  assert.ok(form);
  const slugInput = field(form, 'Đường dẫn');
  assert.equal(slugInput.getAttribute('placeholder'), 'card-man-hinh');
  assert.equal(slugInput.getAttribute('title'), 'Chỉ dùng chữ thường không dấu, số và dấu gạch ngang.');
  await setValue(field(form, 'Tên'), 'GPU'); await setValue(slugInput, 'gpu');
  await click(button('Lưu danh mục', form));
  await waitFor(() => requests.some(item => item.method === 'post'));
  await waitFor(() => document.querySelector('dialog') === null);
  const body = JSON.parse(requests.find(item => item.method === 'post').data);
  assert.deepEqual(body, { name: 'GPU', slug: 'gpu', parentId: null, description: '', active: true });
  assert.ok(document.body.textContent.includes('Đã lưu danh mục GPU.'));
});

test('admin list includes hidden products and filters them', async () => {
  await mount('/admin/products', h(Products));
  await waitFor(() => document.body.textContent.includes('CPU Box'));
  assert.match(document.body.textContent, /Đã ẩn/);
  const addLink = [...document.querySelectorAll('a')].find(item => item.textContent === 'Thêm sản phẩm');
  assert.ok(addLink);
  assert.ok(addLink.classList.contains('bg-zinc-950'));
  await selectComboboxOption('Trạng thái', 'Đã ẩn', document.querySelector('form'));
  assert.ok(requests.some(item => item.url.includes('status=INACTIVE')));
});

test('admin product list category and brand combobox filters are searchable and send exact ids', async () => {
  await mount('/admin/products', h(Products));
  await waitFor(() => document.body.textContent.includes('CPU Box'));
  const form = document.querySelector('form');
  assert.equal(form.querySelector('select'), null);

  const categoryTrigger = comboboxTrigger('Danh mục', form);
  await click(categoryTrigger);
  const categorySearch = form.querySelector('input[placeholder="Tìm..."]');
  assert.ok(categorySearch);
  await setValue(categorySearch, 'cpu');
  const cpuOption = [...form.querySelectorAll('[role="option"]')].find(el => el.textContent.trim() === 'CPU');
  assert.ok(cpuOption);
  await click(cpuOption);
  assert.ok(requests.some(item => item.url.includes('categoryId=10')));

  const brandTrigger = comboboxTrigger('Thương hiệu', form);
  await click(brandTrigger);
  const brandSearch = form.querySelector('input[placeholder="Tìm..."]');
  assert.ok(brandSearch);
  await setValue(brandSearch, 'intel');
  const intelOption = [...form.querySelectorAll('[role="option"]')].find(el => el.textContent.trim() === 'Intel');
  assert.ok(intelOption);
  await click(intelOption);
  assert.ok(requests.some(item => item.url.includes('categoryId=10') && item.url.includes('brandId=20')));
});

test('creates a product with numeric category and brand IDs', async () => {
  await mount('/admin/products/new', h(Editor));
  await waitFor(() => button('Lưu thay đổi') && !button('Lưu thay đổi').disabled);
  const form = document.querySelector('form');
  await setValue(field(form, 'Tên sản phẩm'), 'New CPU'); await setValue(field(form, 'Đường dẫn'), 'new-cpu');
  assert.equal(form.checkValidity(), false);
  await selectComboboxOption('Danh mục', 'CPU', form); await selectComboboxOption('Thương hiệu', 'Intel', form);
  assert.equal(form.checkValidity(), true);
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
  assert.equal(specForm.checkValidity(), false);
  await selectComboboxOption('Thuộc tính', 'Số nhân', specForm); await setValue(field(specForm, 'Giá trị'), '8');
  assert.equal(specForm.checkValidity(), true);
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
  await waitFor(() => document.querySelector('button[role="switch"][aria-label="Hiển thị CPU"]'));
  await click(document.querySelector('button[role="switch"][aria-label="Hiển thị CPU"]'));
  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.ok(dialog.textContent.includes('Ẩn danh mục?'));
  await click(button('Hủy', dialog));
  assert.equal(document.querySelector('dialog'), null);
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

test('product editor hides raw spec types, formats price cleanly, and renders primary actions and info hints', async () => {
  await mount('/admin/products/1', h(Editor), '/admin/products/:id');
  await waitFor(() => button('Thêm thông số') && !button('Thêm thông số').disabled);
  await click(button('Thêm thông số'));
  const text = document.body.textContent;
  assert.equal(text.includes('NUMBER'), false);
  assert.equal(text.includes('BOOLEAN'), false);
  assert.equal(text.includes('(slug)'), false);
  assert.equal(text.includes('VNĐ ·'), false);
  const saveButtons = [...document.querySelectorAll('button')].filter(item => item.textContent === 'Lưu thay đổi');
  assert.ok(saveButtons.length >= 1);
  saveButtons.forEach(item => assert.ok(item.classList.contains('bg-zinc-950')));
  const variantHint = document.querySelector('button[aria-label="Giải thích: Biến thể"]');
  const imageHint = document.querySelector('button[aria-label="Giải thích: Ảnh sản phẩm"]');
  assert.ok(variantHint);
  assert.ok(imageHint);
});

test('product list renders image link and visibility switch with confirm-off and put-on', async () => {
  product = { ...product, status: 'ACTIVE', primaryImageUrl: 'https://example.com/cpu-main.png' };
  await mount('/admin/products', h(Products));
  await waitFor(() => document.body.textContent.includes('Intel · CPU'));

  const editLink = document.querySelector('a[href="/admin/products/1"]');
  assert.ok(editLink);
  assert.ok(editLink.textContent.includes('CPU Box'));
  assert.ok(editLink.textContent.includes('Intel · CPU'));
  const thumb = editLink.querySelector('img');
  assert.ok(thumb);
  assert.equal(thumb.getAttribute('alt'), '');
  assert.equal(thumb.getAttribute('loading'), 'lazy');
  assert.equal(thumb.getAttribute('src'), 'https://example.com/cpu-main.png');
  assert.equal([...document.querySelectorAll('a,button')].some(item => item.textContent === 'Sửa'), false);

  const toggle = document.querySelector('button[role="switch"]');
  assert.ok(toggle);
  assert.equal(toggle.closest('a'), null);
  assert.equal(toggle.getAttribute('aria-checked'), 'true');
  assert.equal(toggle.getAttribute('aria-label'), 'Hiện CPU Box với khách hàng');
  assert.ok(document.body.textContent.includes('Hiện với khách'));

  await click(toggle);
  let dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.ok(dialog.textContent.includes('Ẩn sản phẩm?'));
  assert.ok(dialog.textContent.includes('"CPU Box" sẽ không còn hiện với khách hàng. Lịch sử đơn hàng và SKU được giữ lại.'));
  await click(button('Hủy', dialog));
  assert.equal(document.querySelector('dialog'), null);
  assert.equal(requests.some(item => item.method === 'delete'), false);

  await click(toggle);
  dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  await click(button('Ẩn sản phẩm', dialog));
  await waitFor(() => requests.some(item => item.method === 'delete' && item.url === '/admin/products/1'));
  assert.equal(requests.filter(item => item.method === 'delete').length, 1);
  await waitFor(() => document.querySelector('dialog') === null);
  await waitFor(() => document.querySelector('button[role="switch"]')?.getAttribute('aria-checked') === 'false');
  assert.ok(document.body.textContent.includes('Đã ẩn CPU Box.'));

  await click(document.querySelector('button[role="switch"]'));
  assert.equal(document.querySelector('dialog'), null);
  await waitFor(() => requests.some(item => item.method === 'put' && item.url === '/admin/products/1'));
  await waitFor(() => document.body.textContent.includes('Đã hiện lại CPU Box.'));
  const putReq = requests.find(item => item.method === 'put' && item.url === '/admin/products/1');
  const payload = JSON.parse(putReq.data);
  assert.deepEqual(payload, {
    categoryId: 10,
    brandId: 20,
    name: 'CPU Box',
    slug: 'cpu-box',
    description: '',
    warrantyMonths: 36,
    conditionType: 'NEW_FULLBOX',
    status: 'ACTIVE',
  });
});

test('variant sale price formats with thousand separators and submits as number', async () => {
  await mount('/admin/products/1', h(Editor), '/admin/products/:id');
  await waitFor(() => button('Sửa SKU'));
  await click(button('Sửa SKU'));
  const form = document.querySelector('form[aria-label="Sửa SKU"]');
  const listPriceInput = field(form, 'Giá niêm yết (VNĐ)');
  const salePriceInput = field(form, 'Giá bán (VNĐ)');
  assert.equal(salePriceInput.getAttribute('type'), 'text');
  assert.equal(salePriceInput.getAttribute('inputmode'), 'numeric');

  await setValue(listPriceInput, '8,500,000 ₫');
  await setValue(salePriceInput, '7990000');
  assert.equal(listPriceInput.value, '8.500.000');
  assert.equal(salePriceInput.value, '7.990.000');

  await click(button('Lưu thay đổi', form));
  await waitFor(() => requests.some(item => item.method === 'put' && item.url.includes('/variants/')));
  const body = JSON.parse(requests.find(item => item.method === 'put' && item.url.includes('/variants/')).data);
  assert.equal(body.listPrice, 8500000);
  assert.equal(body.salePrice, 7990000);
  assert.equal(typeof body.salePrice, 'number');
});

test('customer preview reflects unsaved edits without API writes or reviews fetch and preserves form state', async () => {
  await mount('/admin/products/1', h(Editor), '/admin/products/:id');
  await waitFor(() => button('Xem như khách hàng'));

  const infoForm = document.querySelector('form');
  const nameInput = field(infoForm, 'Tên sản phẩm');
  await setValue(nameInput, 'CPU Box Bản Nháp');
  const requestCountBefore = requests.length;

  await click(button('Xem như khách hàng'));
  assert.equal(button('Xem như khách hàng').getAttribute('aria-pressed'), 'true');
  const previewArticle = document.querySelector('article');
  assert.ok(previewArticle);
  assert.ok(previewArticle.textContent.includes('CPU Box Bản Nháp'));
  assert.ok(document.body.textContent.includes('Đang xem cả thay đổi chưa lưu.'));
  assert.ok(document.body.textContent.includes('Sản phẩm đang ẩn, khách hàng chưa thấy trang này.'));
  assert.ok(document.body.textContent.includes('Chưa có SKU hoạt động, khách hàng chưa thấy sản phẩm này.'));

  const addedRequests = requests.slice(requestCountBefore);
  assert.equal(addedRequests.some(item => ['post', 'put', 'delete'].includes(item.method)), false);
  assert.equal(addedRequests.some(item => item.url.includes('/reviews')), false);

  await click(button('Chỉnh sửa'));
  assert.equal(button('Chỉnh sửa').getAttribute('aria-pressed'), 'true');
  assert.equal(field(document.querySelector('form'), 'Tên sản phẩm').value, 'CPU Box Bản Nháp');
});

test('selecting local image file blocks save until removed or uploaded and never sends blob URLs', async () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = () => 'blob:https://localhost/mock-preview';
  URL.revokeObjectURL = () => {};
  try {
    await mount('/admin/products/1', h(Editor), '/admin/products/:id');
    await waitFor(() => button('Lưu ảnh'));
    const imageForm = document.querySelector('form[aria-label="Ảnh sản phẩm"]');
    const fileInput = imageForm.querySelector('input[type="file"]');
    assert.ok(fileInput);

    const pngFile = new window.File(['fake-image'], 'cpu-front.png', { type: 'image/png' });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [pngFile], configurable: true });
      fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();

    assert.equal(imageForm.textContent.includes('Chưa thể tải ảnh lên'), false);
    assert.ok(button('Tải ảnh lên', imageForm));
    assert.ok(imageForm.textContent.includes('cpu-front.png'));

    await click(button('Lưu ảnh', imageForm));
    assert.equal(requests.some(item => item.method === 'put' && item.url.endsWith('/images')), false);
    assert.equal(
      imageForm.querySelector('[role="alert"]')?.textContent?.trim(),
      'Còn ảnh chưa tải lên. Hãy bấm Tải ảnh lên hoặc bỏ ảnh đó.',
    );
    assert.equal(requests.some(item => String(item.data ?? '').includes('blob:')), false);

    await click(button('Bỏ', imageForm));
    assert.equal(imageForm.querySelector('[role="alert"]'), null);

    await click(button('Lưu ảnh', imageForm));
    await waitFor(() => requests.some(item => item.method === 'put' && item.url.endsWith('/images')));
    const saveReq = requests.find(item => item.method === 'put' && item.url.endsWith('/images'));
    assert.equal(saveReq.data.includes('blob:'), false);
    assert.deepEqual(JSON.parse(saveReq.data), { items: [] });
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});

test('saving reordered images clears preview unsaved warning', async () => {
  await mount('/admin/products/1', h(Editor), '/admin/products/:id');
  await waitFor(() => button('Thêm ảnh') && button('Xem như khách hàng'));

  const imageForm = document.querySelector('form[aria-label="Ảnh sản phẩm"]');
  await click(button('Thêm ảnh', imageForm));
  await click(button('Thêm ảnh', imageForm));
  await click(button('Thêm ảnh', imageForm));

  const urlInputs = [...imageForm.querySelectorAll('input[type="url"]')];
  assert.equal(urlInputs.length, 3);
  assert.equal(imageForm.querySelectorAll('input[type="number"]').length, 0);

  await setValue(urlInputs[0], 'https://example.com/cpu-main.png');
  await setValue(urlInputs[1], 'https://example.com/cpu-third.png');
  await setValue(urlInputs[2], 'https://example.com/cpu-second.png');

  await click(imageForm.querySelector('button[aria-label="Đưa ảnh ở vị trí 3 lên"]'));
  await click(button('Lưu ảnh', imageForm));
  await waitFor(() => document.body.textContent.includes('Đã lưu ảnh.'));
  assert.deepEqual(images.map(item => item.sortOrder), [1, 2, 3]);
  assert.deepEqual(images.map(item => item.imageUrl), [
    'https://example.com/cpu-main.png',
    'https://example.com/cpu-second.png',
    'https://example.com/cpu-third.png',
  ]);

  await click(button('Xem như khách hàng'));
  assert.equal(button('Xem như khách hàng').getAttribute('aria-pressed'), 'true');
  assert.equal(document.body.textContent.includes('Đang xem cả thay đổi chưa lưu.'), false);
});

test('normalizes duplicate image sort orders on load without unsaved warning and promotes second image as primary cleanly', async () => {
  const originalImages = images;
  images = [
    { id: 101, variantId: null, imageUrl: 'https://example.com/cpu-first.png', primaryImage: true, sortOrder: 1 },
    { id: 102, variantId: null, imageUrl: 'https://example.com/cpu-second.png', primaryImage: false, sortOrder: 1 },
  ];
  try {
    await mount('/admin/products/1', h(Editor), '/admin/products/:id');
    await waitFor(() => document.querySelector('form[aria-label="Ảnh sản phẩm"]')?.textContent.includes('Vị trí 1'));

    const imageForm = document.querySelector('form[aria-label="Ảnh sản phẩm"]');
    assert.ok(imageForm);
    assert.ok(imageForm.textContent.includes('Vị trí 1'));
    assert.ok(imageForm.textContent.includes('Vị trí 2'));
    assert.equal(requests.some(item => item.method === 'put'), false);

    await click(button('Xem như khách hàng'));
    assert.equal(button('Xem như khách hàng').getAttribute('aria-pressed'), 'true');
    assert.equal(document.body.textContent.includes('Đang xem cả thay đổi chưa lưu.'), false);

    await click(button('Chỉnh sửa'));
    const radios = [...imageForm.querySelectorAll('input[type="radio"][name="primary-image"]')];
    assert.equal(radios.length, 2);
    assert.equal(radios[0].checked, true);
    assert.equal(radios[1].checked, false);

    await click(radios[1]);
    await click(button('Lưu ảnh', imageForm));
    await waitFor(() => requests.some(item => item.method === 'put' && item.url.endsWith('/images')));

    const putReq = requests.find(item => item.method === 'put' && item.url.endsWith('/images'));
    const payload = JSON.parse(putReq.data);
    assert.deepEqual(payload, {
      items: [
        { id: 102, variantId: null, imageUrl: 'https://example.com/cpu-second.png', primaryImage: true, sortOrder: 1 },
        { id: 101, variantId: null, imageUrl: 'https://example.com/cpu-first.png', primaryImage: false, sortOrder: 2 },
      ],
    });
    for (const item of payload.items) {
      assert.deepEqual(Object.keys(item).sort(), ['id', 'imageUrl', 'primaryImage', 'sortOrder', 'variantId']);
    }
  } finally {
    images = originalImages;
  }
});

test('customer preview warns when selected category is hidden', async () => {
  category.active = false;
  try {
    await mount('/admin/products/1', h(Editor), '/admin/products/:id');
    await waitFor(() => button('Xem như khách hàng') && document.body.textContent.includes('CPU (đã ẩn)'));
    await click(button('Xem như khách hàng'));
    assert.ok(document.body.textContent.includes('Danh mục đang ẩn, khách hàng chưa thấy sản phẩm này.'));
    assert.equal(document.body.textContent.includes('Thương hiệu đang ẩn, khách hàng chưa thấy sản phẩm này.'), false);
  } finally {
    category.active = true;
  }
});

test('customer preview pre-selects cheaper active SKU and displays its price even when higher-priced SKU has smaller id', async () => {
  const originalVariants = variants;
  variants = [
    { id: 2, productId: 1, sku: 'CPU-HIGH', variantName: 'Bản cao giá', listPrice: 5500000, salePrice: 5000000, stockQuantity: 7, lowStockThreshold: 5, active: true },
    { id: 3, productId: 1, sku: 'CPU-LOW', variantName: 'Bản giá rẻ', listPrice: 4500000, salePrice: 4000000, stockQuantity: 7, lowStockThreshold: 5, active: true },
  ];
  try {
    await mount('/admin/products/1', h(Editor), '/admin/products/:id');
    await waitFor(() => button('Xem như khách hàng') && document.body.textContent.includes('CPU-LOW'));
    await click(button('Xem như khách hàng'));

    const previewArticle = document.querySelector('article');
    assert.ok(previewArticle);
    const skuButtons = [...previewArticle.querySelectorAll('fieldset button')];
    assert.equal(skuButtons.length, 2);
    assert.ok(skuButtons[0].textContent.includes('Bản giá rẻ'));
    assert.equal(skuButtons[0].getAttribute('aria-pressed'), 'true');
    assert.ok(skuButtons[1].textContent.includes('Bản cao giá'));
    assert.equal(skuButtons[1].getAttribute('aria-pressed'), 'false');

    const priceSpan = previewArticle.querySelector('span.text-2xl');
    assert.ok(priceSpan);
    assert.equal(priceSpan.textContent, formatPrice(4000000));
    assert.ok(previewArticle.textContent.includes('SKU: CPU-LOW'));
  } finally {
    variants = originalVariants;
  }
});

test('hiding a product keeps the dialog open on API error, avoids duplicate notice, and clears error on cancel', async () => {
  product = { ...product, status: 'ACTIVE' };
  rejectDelete = true;
  await mount('/admin/products', h(Products));
  await waitFor(() => document.querySelector('button[role="switch"]'));

  await click(document.querySelector('button[role="switch"]'));
  let dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  await click(button('Ẩn sản phẩm', dialog));

  await waitFor(() => dialog.querySelector('[role="alert"]'));
  assert.equal(document.querySelector('dialog')?.open, true);
  assert.match(dialog.querySelector('[role="alert"]').textContent, /Máy chủ đang gặp sự cố/);
  assert.equal(document.querySelectorAll('[role="alert"]').length, 1);

  await click(button('Hủy', dialog));
  assert.equal(document.querySelector('dialog'), null);
  assert.equal(document.querySelector('[role="alert"]'), null);

  await click(document.querySelector('button[role="switch"]'));
  dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.equal(dialog.querySelector('[role="alert"]'), null);
  await click(button('Ẩn sản phẩm', dialog));
  await waitFor(() => dialog.querySelector('[role="alert"]'));

  rejectDelete = false;
  await click(button('Ẩn sản phẩm', dialog));
  await waitFor(() => document.querySelector('dialog') === null);
  await waitFor(() => document.querySelector('button[role="switch"]')?.getAttribute('aria-checked') === 'false');
});

test('hiding a SKU requires dialog confirmation, handles API error, and sends one DELETE on confirm', async () => {
  variants = [{ ...variants[0], active: true }];
  await mount('/admin/products/1', h(Editor), '/admin/products/:id');
  await waitFor(() => button('Ẩn SKU') && !button('Ẩn SKU').disabled);

  await click(button('Ẩn SKU'));
  let dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.ok(dialog.textContent.includes('Ẩn SKU?'));
  assert.ok(dialog.textContent.includes('SKU CPU-001 sẽ không còn hiện với khách hàng. Lịch sử đơn hàng và tồn kho được giữ lại.'));
  await click(button('Hủy', dialog));
  assert.equal(document.querySelector('dialog'), null);
  assert.equal(requests.some(item => item.method === 'delete'), false);

  rejectDelete = true;
  await click(button('Ẩn SKU'));
  dialog = document.querySelector('dialog');
  await click(button('Ẩn SKU', dialog));
  await waitFor(() => dialog.querySelector('[role="alert"]'));
  assert.equal(document.querySelector('dialog')?.open, true);
  assert.equal(document.querySelectorAll('[role="alert"]').length, 1);

  await click(button('Hủy', dialog));
  assert.equal(document.querySelector('dialog'), null);
  assert.equal(document.querySelector('[role="alert"]'), null);

  requests = [];
  rejectDelete = false;
  await click(button('Ẩn SKU'));
  dialog = document.querySelector('dialog');
  await click(button('Ẩn SKU', dialog));
  await waitFor(() => document.querySelector('dialog') === null);
  assert.equal(requests.filter(item => item.method === 'delete' && item.url === '/admin/products/1/variants/2').length, 1);
  assert.ok(document.body.textContent.includes('Đã ẩn SKU CPU-001.'));
  await waitFor(() => button('Ẩn SKU')?.disabled === true);
});

test('hiding a category confirms via dialog, keeps dialog on error, and sends one DELETE on confirm', async () => {
  await mount('/admin/categories', h(Reference, { kind: 'categories' }));
  await waitFor(() => document.querySelector('button[role="switch"][aria-label="Hiển thị CPU"]'));

  await click(document.querySelector('button[role="switch"][aria-label="Hiển thị CPU"]'));
  let dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.ok(dialog.textContent.includes('Ẩn danh mục?'));
  assert.ok(dialog.textContent.includes('"CPU" sẽ bị ẩn, bạn có thể bật lại bất cứ lúc nào. Sản phẩm thuộc danh mục này cũng không còn hiện với khách hàng.'));

  rejectDelete = { response: { status: 409, data: { error: { code: 'CATALOG_IN_USE', message: 'Danh mục đang được sử dụng.' } } } };
  await click(button('Ẩn danh mục', dialog));
  await waitFor(() => dialog.querySelector('[role="alert"]'));
  assert.equal(dialog.querySelector('[role="alert"]').textContent, 'Danh mục đang được sử dụng.');
  assert.equal(document.querySelectorAll('[role="alert"]').length, 1);

  await click(button('Hủy', dialog));
  assert.equal(document.querySelector('dialog'), null);
  assert.equal(document.querySelector('[role="alert"]'), null);

  requests = [];
  rejectDelete = false;
  await click(document.querySelector('button[role="switch"][aria-label="Hiển thị CPU"]'));
  dialog = document.querySelector('dialog');
  await click(button('Ẩn danh mục', dialog));
  await waitFor(() => document.querySelector('dialog') === null);
  assert.equal(requests.filter(item => item.method === 'delete' && item.url === '/admin/categories/10').length, 1);
  await waitFor(() => document.querySelector('button[role="switch"][aria-label="Hiển thị CPU"]')?.getAttribute('aria-checked') === 'false');
  const row = document.querySelector('tbody tr');
  assert.ok(row?.classList.contains('bg-zinc-50/70'));
  assert.ok(document.body.textContent.includes('Đã ẩn danh mục CPU.'));
});

test('editing a category opens prefilled dialog and sends PUT with expected payload', async () => {
  await mount('/admin/categories', h(Reference, { kind: 'categories' }));
  await waitFor(() => button('Sửa'));

  const editButton = button('Sửa');
  await click(editButton);
  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.equal(dialog.querySelector('h2')?.textContent, 'Sửa danh mục');

  const form = dialog.querySelector('form');
  assert.equal(field(form, 'Tên').value, 'CPU');
  assert.equal(field(form, 'Đường dẫn').value, 'cpu');
  assert.equal(field(form, 'Hiển thị').checked, true);

  await setValue(field(form, 'Tên'), 'Bộ xử lý');
  await setValue(field(form, 'Mô tả'), 'Vi xử lý máy tính');
  await click(button('Lưu danh mục', form));

  await waitFor(() => requests.some(item => item.method === 'put' && item.url === '/admin/categories/10'));
  await waitFor(() => document.querySelector('dialog') === null);
  const putReq = requests.find(item => item.method === 'put' && item.url === '/admin/categories/10');
  assert.deepEqual(JSON.parse(putReq.data), {
    name: 'Bộ xử lý',
    slug: 'cpu',
    parentId: null,
    description: 'Vi xử lý máy tính',
    active: true,
  });
  assert.ok(document.body.textContent.includes('Đã lưu danh mục Bộ xử lý.'));
  assert.equal(document.activeElement, editButton);
});

test('enabling a hidden category sends PUT immediately with active true and all form fields', async () => {
  category = { ...category, active: false, description: 'Vi xử lý' };
  await mount('/admin/categories', h(Reference, { kind: 'categories' }));
  await waitFor(() => document.querySelector('button[role="switch"][aria-label="Hiển thị CPU"]'));

  const catSwitch = document.querySelector('button[role="switch"][aria-label="Hiển thị CPU"]');
  assert.equal(catSwitch.getAttribute('aria-checked'), 'false');
  assert.ok(catSwitch.closest('tr')?.classList.contains('bg-zinc-50/70'));

  await click(catSwitch);
  assert.equal(document.querySelector('dialog'), null);
  await waitFor(() => requests.some(item => item.method === 'put' && item.url === '/admin/categories/10'));
  const catPut = requests.find(item => item.method === 'put' && item.url === '/admin/categories/10');
  assert.deepEqual(JSON.parse(catPut.data), {
    name: 'CPU',
    slug: 'cpu',
    parentId: null,
    description: 'Vi xử lý',
    active: true,
  });
  await waitFor(() => document.querySelector('button[role="switch"][aria-label="Hiển thị CPU"]')?.getAttribute('aria-checked') === 'true');
  assert.ok(document.body.textContent.includes('Đã hiện lại danh mục CPU.'));
});

test('enabling a hidden brand sends PUT immediately with active true and all form fields', async () => {
  brand = { ...brand, active: false, logoUrl: 'https://example.com/intel.png' };
  await mount('/admin/brands', h(Reference, { kind: 'brands' }));
  await waitFor(() => document.querySelector('button[role="switch"][aria-label="Hiển thị Intel"]'));

  const brandSwitch = document.querySelector('button[role="switch"][aria-label="Hiển thị Intel"]');
  assert.equal(brandSwitch.getAttribute('aria-checked'), 'false');
  assert.ok(brandSwitch.closest('tr')?.classList.contains('bg-zinc-50/70'));

  await click(brandSwitch);
  assert.equal(document.querySelector('dialog'), null);
  await waitFor(() => requests.some(item => item.method === 'put' && item.url === '/admin/brands/20'));
  const brandPut = requests.find(item => item.method === 'put' && item.url === '/admin/brands/20');
  assert.deepEqual(JSON.parse(brandPut.data), {
    name: 'Intel',
    slug: 'intel',
    logoUrl: 'https://example.com/intel.png',
    active: true,
  });
  await waitFor(() => document.querySelector('button[role="switch"][aria-label="Hiển thị Intel"]')?.getAttribute('aria-checked') === 'true');
  assert.ok(document.body.textContent.includes('Đã hiện lại thương hiệu Intel.'));
});

test('save error keeps form dialog open with entered values and clears state on reopen', async () => {
  rejectSave = true;
  await mount('/admin/categories', h(Reference, { kind: 'categories' }));
  await waitFor(() => button('Thêm danh mục'));

  const addButton = button('Thêm danh mục');
  await click(addButton);
  let dialog = document.querySelector('dialog');
  let form = dialog.querySelector('form');
  await setValue(field(form, 'Tên'), 'RAM');
  await setValue(field(form, 'Đường dẫn'), 'ram');
  await click(button('Lưu danh mục', form));

  await waitFor(() => dialog.querySelector('[role="alert"]'));
  assert.equal(dialog.open, true);
  assert.equal(document.querySelectorAll('[role="alert"]').length, 1);
  assert.equal(field(form, 'Tên').value, 'RAM');
  assert.equal(field(form, 'Đường dẫn').value, 'ram');

  await click(button('Hủy', dialog));
  assert.equal(document.querySelector('dialog'), null);
  assert.equal(document.querySelector('[role="alert"]'), null);
  assert.equal(document.activeElement, addButton);

  rejectSave = false;
  await click(addButton);
  dialog = document.querySelector('dialog');
  form = dialog.querySelector('form');
  assert.equal(dialog.querySelector('[role="alert"]'), null);
  assert.equal(field(form, 'Tên').value, '');
  assert.equal(field(form, 'Đường dẫn').value, '');
});

test('attribute table shows Vietnamese data type labels and form submits NUMBER', async () => {
  await mount('/admin/categories/10/attributes', h(Reference, { kind: 'attributes' }), '/admin/categories/:categoryId/attributes');
  await waitFor(() => document.querySelector('h1')?.textContent === 'Thông số của CPU');
  await waitFor(() => document.body.textContent.includes('Số nhân'));

  const tableText = document.querySelector('table')?.textContent ?? '';
  assert.ok(tableText.includes('Số'));
  assert.ok(tableText.includes('Có hoặc không'));
  assert.ok(tableText.includes('—'));
  assert.equal(tableText.includes('NUMBER'), false);
  assert.equal(tableText.includes('BOOLEAN'), false);
  assert.equal(tableText.includes('TEXT'), false);

  await click(button('Thêm thông số'));
  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  const form = dialog.querySelector('form');
  const codeInput = field(form, 'Mã thông số');
  assert.equal(codeInput.getAttribute('placeholder'), 'so_nhan');
  assert.equal(codeInput.getAttribute('title'), 'Bắt đầu bằng chữ thường, chỉ dùng chữ thường không dấu, số và dấu gạch dưới.');

  const dataTypeOptions = await openComboboxOptions('Kiểu dữ liệu', form);
  assert.deepEqual(
    dataTypeOptions.map(opt => opt.textContent.trim()),
    ['Chữ', 'Số', 'Có hoặc không'],
  );
  await click(dataTypeOptions[1]);

  await setValue(field(form, 'Tên'), 'Xung nhịp');
  await setValue(codeInput, 'xung_nhip');
  await setValue(field(form, 'Đơn vị'), 'GHz');
  await setValue(field(form, 'Thứ tự'), '2');
  await click(button('Lưu thông số', form));

  await waitFor(() => requests.some(item => item.method === 'post' && item.url === '/admin/categories/10/attributes'));
  await waitFor(() => document.querySelector('dialog') === null);
  const postReq = requests.find(item => item.method === 'post' && item.url === '/admin/categories/10/attributes');
  assert.deepEqual(JSON.parse(postReq.data), {
    name: 'Xung nhịp',
    code: 'xung_nhip',
    unit: 'GHz',
    dataType: 'NUMBER',
    filterable: true,
    displayOrder: 2,
  });
  assert.ok(document.body.textContent.includes('Đã lưu thông số Xung nhịp.'));
});

test('deleting an attribute confirms via dialog and sends DELETE', async () => {
  await mount('/admin/categories/10/attributes', h(Reference, { kind: 'attributes' }), '/admin/categories/:categoryId/attributes');
  await waitFor(() => document.body.textContent.includes('Số nhân'));

  const firstRow = document.querySelector('tbody tr');
  await click(button('Xóa', firstRow));
  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.ok(dialog.textContent.includes('Xóa thông số?'));
  assert.ok(dialog.textContent.includes('"Số nhân" sẽ bị xóa. Chỉ xóa được khi chưa có sản phẩm sử dụng.'));

  await click(button('Xóa thông số', dialog));
  await waitFor(() => document.querySelector('dialog') === null);
  assert.equal(requests.filter(item => item.method === 'delete' && item.url === '/admin/categories/10/attributes/30').length, 1);
  assert.ok(document.body.textContent.includes('Đã xóa thông số Số nhân.'));
  await waitFor(() => !document.querySelector('tbody')?.textContent.includes('Số nhân'));
});

test('brand logo falls back to initial letter when image fails to load', async () => {
  brand = { ...brand, logoUrl: 'https://example.com/broken-logo.png' };
  await mount('/admin/brands', h(Reference, { kind: 'brands' }));
  await waitFor(() => document.querySelector('tbody tr'));

  const row = document.querySelector('tbody tr');
  const img = row.querySelector('img');
  assert.ok(img);
  assert.equal(img.getAttribute('src'), 'https://example.com/broken-logo.png');
  assert.equal(img.getAttribute('alt'), '');

  await act(async () => {
    img.dispatchEvent(new window.Event('error'));
  });
  await settle();

  assert.equal(row.querySelector('img'), null);
  const fallback = row.querySelector('td:first-child span[aria-hidden="true"]');
  assert.ok(fallback);
  assert.equal(fallback.textContent, 'I');
  assert.ok(fallback.classList.contains('bg-zinc-100'));
});

test('brand form uses cooler-master slug placeholder and hide dialog shows toggle-back copy', async () => {
  await mount('/admin/brands', h(Reference, { kind: 'brands' }));
  await waitFor(() => document.querySelector('tbody tr') && button('Thêm thương hiệu'));

  await click(button('Thêm thương hiệu'));
  let dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  const form = dialog.querySelector('form');
  assert.ok(form);
  assert.equal(field(form, 'Đường dẫn').getAttribute('placeholder'), 'cooler-master');
  await click(button('Hủy', dialog));
  assert.equal(document.querySelector('dialog'), null);

  await click(document.querySelector('button[role="switch"][aria-label="Hiển thị Intel"]'));
  dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.ok(dialog.textContent.includes('Ẩn thương hiệu?'));
  assert.ok(dialog.textContent.includes('"Intel" sẽ bị ẩn, bạn có thể bật lại bất cứ lúc nào. Sản phẩm thuộc thương hiệu này cũng không còn hiện với khách hàng.'));
});

test('brand dialog local logo blocks save until removed or uploaded, replaces previous file, revokes URL, and never submits blob URLs', async () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  let seq = 0;
  const revoked = [];
  URL.createObjectURL = () => `blob:https://localhost/brand-logo-${++seq}`;
  URL.revokeObjectURL = url => { revoked.push(url); };

  try {
    await mount('/admin/brands', h(Reference, { kind: 'brands' }));
    await waitFor(() => button('Thêm thương hiệu'));
    await click(button('Thêm thương hiệu'));

    const dialog = document.querySelector('dialog');
    assert.ok(dialog && dialog.open);
    assert.ok(dialog.textContent.includes('Logo'));

    const fileInput = dialog.querySelector('input[type="file"]');
    assert.ok(fileInput);
    assert.equal(fileInput.multiple, false);
    assert.equal(fileInput.hasAttribute('multiple'), false);

    const pickButton = button('Chọn ảnh từ máy', dialog);
    assert.ok(pickButton);
    assert.equal(pickButton.getAttribute('type'), 'button');
    await click(pickButton);
    assert.equal(requests.some(item => item.method === 'post'), false);

    const firstFile = new window.File(['first'], 'logo-one.png', { type: 'image/png' });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [firstFile], configurable: true });
      fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();

    assert.equal(dialog.textContent.includes('Chưa thể tải ảnh lên'), false);
    assert.ok(button('Tải ảnh lên', dialog));
    assert.ok(dialog.textContent.includes('logo-one.png'));

    const secondFile = new window.File(['second'], 'logo-two.webp', { type: 'image/webp' });
    const thirdFile = new window.File(['third'], 'logo-three.png', { type: 'image/png' });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [secondFile, thirdFile], configurable: true });
      fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();

    assert.equal(dialog.textContent.includes('logo-one.png'), false);
    assert.ok(dialog.textContent.includes('logo-two.webp'));
    assert.equal(dialog.textContent.includes('logo-three.png'), false);
    assert.ok(revoked.includes('blob:https://localhost/brand-logo-1'));

    const form = dialog.querySelector('form');
    await setValue(field(form, 'Tên'), 'Cooler Master');
    await setValue(field(form, 'Đường dẫn'), 'cooler-master');
    await click(button('Lưu thương hiệu', form));
    assert.equal(requests.some(item => item.method === 'post' && item.url === '/admin/brands'), false);
    assert.equal(requests.some(item => String(item.data ?? '').includes('blob:')), false);
    assert.equal(document.querySelector('dialog'), dialog);
    assert.equal(
      dialog.querySelector('[role="alert"]')?.textContent?.trim(),
      'Còn ảnh chưa tải lên. Hãy bấm Tải ảnh lên hoặc bỏ ảnh đó.',
    );

    await click(button('Bỏ', dialog));
    assert.equal(dialog.querySelector('[role="alert"]'), null);

    await click(button('Lưu thương hiệu', form));
    await waitFor(() => requests.some(item => item.method === 'post' && item.url === '/admin/brands'));

    const postReq = requests.find(item => item.method === 'post' && item.url === '/admin/brands');
    assert.equal(postReq.data.includes('blob:'), false);
    assert.deepEqual(JSON.parse(postReq.data), {
      name: 'Cooler Master',
      slug: 'cooler-master',
      logoUrl: null,
      active: true,
    });
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});

test('brand dialog logo preview updates live from URL input and falls back to initial on empty or error', async () => {
  await mount('/admin/brands', h(Reference, { kind: 'brands' }));
  await waitFor(() => button('Thêm thương hiệu'));
  await click(button('Thêm thương hiệu'));

  const dialog = document.querySelector('dialog');
  const form = dialog.querySelector('form');
  assert.equal(dialog.querySelector('img'), null);
  assert.equal(dialog.querySelector('span.h-16.w-16')?.textContent, '?');

  await setValue(field(form, 'Tên'), 'Corsair');
  assert.equal(dialog.querySelector('span.h-16.w-16')?.textContent, 'C');

  await setValue(field(form, 'Địa chỉ logo'), 'https://example.com/corsair.png');
  const previewImg = dialog.querySelector('img.h-16.w-16');
  assert.ok(previewImg);
  assert.equal(previewImg.getAttribute('src'), 'https://example.com/corsair.png');

  await act(async () => {
    previewImg.dispatchEvent(new window.Event('error'));
  });
  await settle();
  assert.equal(dialog.querySelector('img.h-16.w-16'), null);
  assert.equal(dialog.querySelector('span.h-16.w-16')?.textContent, 'C');

  await setValue(field(form, 'Địa chỉ logo'), 'https://example.com/corsair-v2.png');
  const updatedImg = dialog.querySelector('img.h-16.w-16');
  assert.ok(updatedImg);
  assert.equal(updatedImg.getAttribute('src'), 'https://example.com/corsair-v2.png');
});

test('category dialog does not include brand logo upload section', async () => {
  await mount('/admin/categories', h(Reference, { kind: 'categories' }));
  await waitFor(() => button('Thêm danh mục'));
  await click(button('Thêm danh mục'));
  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.equal(dialog.querySelector('input[type="file"]'), null);
  assert.equal(dialog.textContent.includes('Chọn ảnh từ máy'), false);
});

test('attribute dialog does not include brand logo upload section', async () => {
  await mount('/admin/categories/10/attributes', h(Reference, { kind: 'attributes' }), '/admin/categories/:categoryId/attributes');
  await waitFor(() => button('Thêm thông số'));
  await click(button('Thêm thông số'));
  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.equal(dialog.querySelector('input[type="file"]'), null);
  assert.equal(dialog.textContent.includes('Chọn ảnh từ máy'), false);
});

test('admin products search input shows example placeholder', async () => {
  await mount('/admin/products', h(Products));
  await waitFor(() => document.body.textContent.includes('CPU Box'));
  const searchInput = field(document.querySelector('form'), 'Tìm tên hoặc SKU');
  assert.ok(searchInput);
  assert.equal(searchInput.getAttribute('placeholder'), 'Ví dụ: RTX 4090');
});

test('categories and brands filter with Vietnamese accents, sort client-side, render productCount with dash fallback, and reset when switching views', async () => {
  const categoriesData = [
    { id: 10, parentId: null, name: 'Đèn LED', slug: 'den-led', description: '', active: true, productCount: 3 },
    { id: 11, parentId: null, name: 'Dây nguồn', slug: 'day-nguon', description: '', active: true, productCount: 0 },
    { id: 12, parentId: null, name: 'Ổ cứng', slug: 'o-cung', description: '', active: true },
  ];
  const brandsData = [
    { id: 20, name: 'Zotac', slug: 'zotac', logoUrl: null, active: true, productCount: 2 },
    { id: 21, name: 'Asus', slug: 'asus', logoUrl: null, active: true, productCount: 2 },
    { id: 22, name: 'Corsair', slug: 'corsair', logoUrl: null, active: true },
  ];
  const baseAdapter = api.defaults.adapter;
  api.defaults.adapter = async config => {
    const path = config.url.split('?')[0];
    if (config.method === 'get' && path === '/admin/categories') {
      requests.push(config);
      return { config, data: { success: true, data: categoriesData }, status: 200, statusText: 'OK', headers: {} };
    }
    if (config.method === 'get' && path === '/admin/brands') {
      requests.push(config);
      return { config, data: { success: true, data: brandsData }, status: 200, statusText: 'OK', headers: {} };
    }
    return baseAdapter(config);
  };

  let navigateTo;
  const NavBridge = () => {
    navigateTo = useNavigate();
    return null;
  };

  await act(async () => root.render(h(QueryClientProvider, { client }, h(AuthContext.Provider,
    { value: { isAdmin: true, getToken: async () => 'catalog-token' } },
    h(MemoryRouter, { initialEntries: ['/admin/categories'] }, h(ToastViewport), h(NavBridge), h(Routes, null,
      h(Route, { path: '/admin/categories', element: h(Reference, { kind: 'categories' }) }),
      h(Route, { path: '/admin/brands', element: h(Reference, { kind: 'brands' }) }),
      h(Route, { path: '/admin/categories/:categoryId/attributes', element: h(Reference, { kind: 'attributes' }) })))))));
  await settle();

  await waitFor(() => document.querySelectorAll('tbody tr').length === 3);
  assert.match(document.querySelector('[role="status"]').textContent, /3 danh mục/);

  // Product count column shows numeric values and '—' when productCount is missing
  const countCells = () => [...document.querySelectorAll('tbody tr')].map(row => row.querySelectorAll('td')[3].textContent.trim());
  const nameCells = () => [...document.querySelectorAll('tbody tr')].map(row => row.querySelectorAll('td')[0].textContent.trim());
  assert.deepEqual(countCells(), ['3', '0', '—']);
  assert.ok(document.querySelector('tbody tr td:nth-child(4)').className.includes('tabular-nums'));
  assert.ok(document.querySelector('tbody tr td:nth-child(4)').className.includes('text-right'));

  // Search box filters case-insensitively and accent-insensitively (đ/d) by name and slug
  const searchInput = document.querySelector('input[type="search"]');
  assert.ok(searchInput);
  assert.equal(searchInput.getAttribute('placeholder'), 'Tên hoặc đường dẫn');
  assert.match(searchInput.closest('label').textContent, /Tìm danh mục/);

  await setValue(searchInput, 'den');
  assert.deepEqual(nameCells(), ['Đèn LED']);
  assert.match(document.querySelector('[role="status"]').textContent, /1 danh mục/);

  await setValue(searchInput, 'o-cung');
  assert.deepEqual(nameCells(), ['Ổ cứng']);

  await setValue(searchInput, 'khong-khop');
  assert.match(document.querySelector('[role="status"]').textContent, /0 danh mục/);
  assert.ok(document.body.textContent.includes('Không tìm thấy danh mục phù hợp.'));

  await setValue(searchInput, '');
  assert.equal(document.querySelectorAll('tbody tr').length, 3);

  // Client-side sort by productCount and name (Vietnamese localeCompare)
  const sortBtn = label => [...document.querySelectorAll('table thead th button')].find(b => b.textContent.trim() === label);
  await click(sortBtn('Số sản phẩm'));
  assert.deepEqual(nameCells(), ['Đèn LED', 'Dây nguồn', 'Ổ cứng']);
  assert.deepEqual(countCells(), ['3', '0', '—']);

  await click(sortBtn('Số sản phẩm'));
  assert.deepEqual(nameCells(), ['Dây nguồn', 'Đèn LED', 'Ổ cứng']);

  await click(sortBtn('Tên'));
  assert.deepEqual(nameCells(), ['Dây nguồn', 'Đèn LED', 'Ổ cứng']);
  await click(sortBtn('Tên'));
  assert.deepEqual(nameCells(), ['Ổ cứng', 'Đèn LED', 'Dây nguồn']);

  // Switching to brands resets search and sort
  await setValue(searchInput, 'day');
  assert.equal(document.querySelectorAll('tbody tr').length, 1);
  await act(async () => { navigateTo('/admin/brands'); });
  await settle();

  await waitFor(() => document.querySelectorAll('tbody tr').length === 3);
  const brandSearch = document.querySelector('input[type="search"]');
  assert.equal(brandSearch.value, '');
  assert.match(brandSearch.closest('label').textContent, /Tìm thương hiệu/);
  assert.equal(sortBtn('Số sản phẩm').closest('th')?.getAttribute('aria-sort'), 'none');

  // Ties in brand productCount break by name ascending (Asus before Zotac), missing at end as '—'
  await click(sortBtn('Số sản phẩm'));
  const brandNames = [...document.querySelectorAll('tbody tr')].map(row => row.querySelector('td:first-child span:last-child').textContent.trim());
  const brandCounts = [...document.querySelectorAll('tbody tr')].map(row => row.querySelectorAll('td')[2].textContent.trim());
  assert.deepEqual(brandNames, ['Asus', 'Zotac', 'Corsair']);
  assert.deepEqual(brandCounts, ['2', '2', '—']);

  // Attributes page has no search box and no productCount column
  await act(async () => { navigateTo('/admin/categories/10/attributes'); });
  await settle();
  await waitFor(() => document.querySelector('h1')?.textContent === 'Thông số của Đèn LED');
  assert.equal(document.querySelector('input[type="search"]'), null);
  assert.equal(document.body.textContent.includes('Số sản phẩm'), false);
});

test('FormDialog in AdminCatalogReference closes open Combobox on first Escape and dialog on second Escape', async () => {
  await mount('/admin/categories', h(Reference, { kind: 'categories' }));
  await waitFor(() => button('Thêm danh mục'));

  await click(button('Thêm danh mục'));
  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);

  const parentTrigger = comboboxTrigger('Danh mục cha', dialog);
  assert.ok(parentTrigger);
  await act(async () => {
    parentTrigger.focus();
  });
  await click(parentTrigger);
  assert.ok(dialog.querySelector('[role="listbox"]'));
  assert.equal(document.activeElement, parentTrigger);

  // Cancel fired after microtasks (before setTimeout 0) must still be ignored
  const delayedCancel = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await Promise.resolve();
    dialog.dispatchEvent(delayedCancel);
  });
  assert.equal(delayedCancel.defaultPrevented, true);
  assert.equal(dialog.querySelector('[role="listbox"]'), null);
  assert.equal(document.querySelector('dialog'), dialog);
  assert.equal(dialog.open, true);
  assert.equal(document.activeElement, parentTrigger);

  await settle();

  // Escape dispatched directly on document while Combobox is open closes only listbox
  await click(parentTrigger);
  assert.ok(dialog.querySelector('[role="listbox"]'));
  await act(async () => {
    document.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  assert.equal(dialog.querySelector('[role="listbox"]'), null);
  assert.equal(document.querySelector('dialog'), dialog);
  assert.equal(dialog.open, true);

  await settle();

  // Second Escape with no popup open closes the dialog
  await act(async () => {
    document.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  await settle();
  assert.equal(document.querySelector('dialog'), null);
});

test('saving a new image syncs server-assigned id so a second save includes id and does not overwrite active drafts', async () => {
  let nextImageId = 501;
  const baseAdapter = api.defaults.adapter;
  api.defaults.adapter = async config => {
    const path = config.url.split('?')[0];
    if (config.method === 'put' && path === '/admin/products/1/images') {
      requests.push(config);
      const data = JSON.parse(config.data);
      images = [...data.items]
        .map(item => ({ ...item, id: item.id ?? nextImageId++ }))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      return { config, data: { success: true, data: images.map(item => ({ ...item })) }, status: 200, statusText: 'OK', headers: {} };
    }
    if (config.method === 'get' && path === '/admin/products/1') {
      requests.push(config);
      return {
        config,
        data: {
          success: true,
          data: {
            product: { ...product },
            variants: variants.map(item => ({ ...item })),
            specifications: specs.map(item => ({ ...item })),
            images: images.map(item => ({ ...item })),
          },
        },
        status: 200,
        statusText: 'OK',
        headers: {},
      };
    }
    return baseAdapter(config);
  };

  await mount('/admin/products/1', h(Editor), '/admin/products/:id');
  await waitFor(() => button('Thêm ảnh'));

  const imageForm = document.querySelector('form[aria-label="Ảnh sản phẩm"]');
  await click(button('Thêm ảnh', imageForm));
  await setValue(field(imageForm, 'Địa chỉ ảnh'), 'https://example.com/new-img.png');
  await click(button('Lưu ảnh', imageForm));
  await waitFor(() => document.body.textContent.includes('Đã lưu ảnh.'));

  const firstSave = requests.find(item => item.method === 'put' && item.url === '/admin/products/1/images');
  assert.ok(firstSave);
  assert.equal('id' in JSON.parse(firstSave.data).items[0], false);

  await setValue(field(imageForm, 'Địa chỉ ảnh'), 'https://example.com/new-img-v2.png');
  await click(button('Lưu ảnh', imageForm));
  await waitFor(() =>
    requests.filter(item => item.method === 'put' && item.url === '/admin/products/1/images').length === 2
    && !button('Lưu ảnh', imageForm)?.disabled
    && client.isMutating() === 0
    && client.isFetching() === 0,
  );

  const imagePuts = requests.filter(item => item.method === 'put' && item.url === '/admin/products/1/images');
  const secondPayload = JSON.parse(imagePuts[1].data);
  assert.equal(secondPayload.items[0].id, 501);
  assert.equal(secondPayload.items[0].imageUrl, 'https://example.com/new-img-v2.png');

  // Active draft is not overwritten by a background refetch
  await setValue(field(imageForm, 'Địa chỉ ảnh'), 'https://example.com/unsaved-draft.png');
  images = [{ id: 501, variantId: null, imageUrl: 'https://example.com/server-updated.png', primaryImage: true, sortOrder: 1 }];
  await act(async () => { await client.invalidateQueries({ queryKey: ['admin-catalog'] }); });
  await waitFor(() => client.isFetching() === 0);
  assert.equal(field(imageForm, 'Địa chỉ ảnh').value, 'https://example.com/unsaved-draft.png');
});

test('product editor compares imagesDirty against normalized images, syncs saved spec ids, and scopes spec drafts by category', async () => {
  let nextSpecId = 701;
  images = [
    { id: 101, variantId: null, imageUrl: 'https://example.com/cpu-first.png', primaryImage: true, sortOrder: 1 },
    { id: 102, variantId: null, imageUrl: 'https://example.com/cpu-second.png', primaryImage: false, sortOrder: 1 },
  ];
  const categoriesData = [
    { id: 10, parentId: null, name: 'CPU', slug: 'cpu', description: '', active: true },
    { id: 11, parentId: null, name: 'GPU', slug: 'gpu', description: '', active: true },
  ];
  const baseAdapter = api.defaults.adapter;
  api.defaults.adapter = async config => {
    const path = config.url.split('?')[0];
    if (config.method === 'get' && path === '/admin/categories') {
      requests.push(config);
      return { config, data: { success: true, data: categoriesData }, status: 200, statusText: 'OK', headers: {} };
    }
    if (config.method === 'get' && path === '/admin/categories/11/attributes') {
      requests.push(config);
      return { config, data: { success: true, data: [] }, status: 200, statusText: 'OK', headers: {} };
    }
    if (config.method === 'put' && path === '/admin/products/1/specifications') {
      requests.push(config);
      const data = JSON.parse(config.data);
      specs = data.items.map(item => ({ ...item, id: item.id ?? nextSpecId++ }));
      return { config, data: { success: true, data: specs.map(item => ({ ...item })) }, status: 200, statusText: 'OK', headers: {} };
    }
    if (config.method === 'get' && path === '/admin/products/1') {
      requests.push(config);
      return {
        config,
        data: {
          success: true,
          data: {
            product: { ...product },
            variants: variants.map(item => ({ ...item })),
            specifications: specs.map(item => ({ ...item })),
            images: images.map(item => ({ ...item })),
          },
        },
        status: 200,
        statusText: 'OK',
        headers: {},
      };
    }
    return baseAdapter(config);
  };

  await mount('/admin/products/1', h(Editor), '/admin/products/:id');
  await waitFor(() => button('Thêm thông số') && !button('Thêm thông số').disabled);

  // Editing and reverting a normalized image clears unsaved warning even when server sortOrders were duplicated
  const imageForm = document.querySelector('form[aria-label="Ảnh sản phẩm"]');
  const urlInputs = [...imageForm.querySelectorAll('input[type="url"]')];
  await setValue(urlInputs[1], 'https://example.com/cpu-second-temp.png');
  await setValue(urlInputs[1], 'https://example.com/cpu-second.png');
  await click(button('Xem như khách hàng'));
  assert.equal(document.body.textContent.includes('Đang xem cả thay đổi chưa lưu.'), false);
  await click(button('Chỉnh sửa'));

  // Saving specs syncs server-assigned id so a second save includes id
  const specForm = document.querySelector('form[aria-label="Thông số kỹ thuật"]');
  await click(button('Thêm thông số', specForm));
  await selectComboboxOption('Thuộc tính', 'Số nhân', specForm);
  await setValue(field(specForm, 'Giá trị'), '8');
  await click(button('Lưu thông số', specForm));
  await waitFor(() => document.body.textContent.includes('Đã lưu thông số.'));

  await setValue(field(specForm, 'Giá trị'), '12');
  await click(button('Lưu thông số', specForm));
  await waitFor(() =>
    requests.filter(item => item.method === 'put' && item.url === '/admin/products/1/specifications').length === 2
    && !button('Lưu thông số', specForm)?.disabled
    && client.isMutating() === 0
    && client.isFetching() === 0,
  );
  const specPuts = requests.filter(item => item.method === 'put' && item.url === '/admin/products/1/specifications');
  assert.equal(JSON.parse(specPuts[1].data).items[0].id, 701);

  // Changing product category drops unsaved spec drafts scoped to the previous category
  await setValue(field(specForm, 'Giá trị'), '16');
  const productForm = document.querySelector('form[aria-label="Thông tin sản phẩm"]');
  await selectComboboxOption('Danh mục', 'GPU', productForm);
  specs = [];
  await click(button('Lưu thay đổi', productForm));
  await waitFor(() => document.body.textContent.includes('Đã lưu sản phẩm.'));
  await click(button('Xem như khách hàng'));
  assert.equal(document.body.textContent.includes('Đang xem cả thay đổi chưa lưu.'), false);
});

test('uploadCatalogImage sends FormData overriding JSON content-type and uploadCatalogImages uploads sequentially in order', async () => {
  const seen = [];
  let inFlight = 0;
  let maxConcurrent = 0;
  const resolvers = [];

  uploadHandler = (config) => {
    inFlight += 1;
    maxConcurrent = Math.max(maxConcurrent, inFlight);
    assert.equal(config.data instanceof FormData, true);
    assert.equal(typeof config.data, 'object');
    assert.notEqual(config.headers.getContentType(), 'application/json');
    const file = config.data.get('file');
    assert.equal(file instanceof window.File, true);
    seen.push(file.name);
    return new Promise((resolve) => {
      resolvers.push(() => {
        inFlight -= 1;
        resolve({
          config,
          data: { success: true, data: { url: `https://cdn.example.com/${file.name}` } },
          status: 200,
          statusText: 'OK',
          headers: {},
        });
      });
    });
  };

  const singleFile = new window.File(['single'], 'single.png', { type: 'image/png' });
  const singlePromise = uploadCatalogImage(async () => 'catalog-token', singleFile);
  await settle();
  assert.deepEqual(seen, ['single.png']);
  resolvers.shift()();
  assert.equal(await singlePromise, 'https://cdn.example.com/single.png');

  seen.length = 0;
  const files = [
    new window.File(['1'], 'first.png', { type: 'image/png' }),
    new window.File(['2'], 'second.webp', { type: 'image/webp' }),
    new window.File(['3'], 'third.jpg', { type: 'image/jpeg' }),
  ];
  const batchPromise = uploadCatalogImages(async () => 'catalog-token', files);
  await settle();
  assert.deepEqual(seen, ['first.png']);

  resolvers.shift()();
  await settle();
  assert.deepEqual(seen, ['first.png', 'second.webp']);

  resolvers.shift()();
  await settle();
  assert.deepEqual(seen, ['first.png', 'second.webp', 'third.jpg']);

  resolvers.shift()();
  const urls = await batchPromise;
  assert.equal(maxConcurrent, 1);
  assert.deepEqual(urls, [
    'https://cdn.example.com/first.png',
    'https://cdn.example.com/second.webp',
    'https://cdn.example.com/third.jpg',
  ]);

  assert.equal(
    catalogError({
      isAxiosError: true,
      response: {
        status: 503,
        data: { error: { code: 'MEDIA_STORAGE_UNAVAILABLE', message: 'Kho ảnh tạm thời không khả dụng.' } },
      },
    }),
    'Kho ảnh tạm thời không khả dụng.',
  );
});

test('product image upload adds uploaded images with first as primary, locks save while uploading, and requires clicking Lưu ảnh', async () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  let seq = 0;
  URL.createObjectURL = () => `blob:https://localhost/prod-${++seq}`;
  URL.revokeObjectURL = () => {};

  const uploadResolvers = [];
  const uploadedNames = [];
  uploadHandler = (config) => {
    assert.equal(config.data instanceof FormData, true);
    const file = config.data.get('file');
    uploadedNames.push(file.name);
    return new Promise((resolve) => {
      uploadResolvers.push(() => resolve({
        config,
        data: { success: true, data: { url: `https://cdn.example.com/${file.name}` } },
        status: 200,
        statusText: 'OK',
        headers: {},
      }));
    });
  };

  try {
    await mount('/admin/products/1', h(Editor), '/admin/products/:id');
    await waitFor(() => button('Lưu ảnh'));
    const imageForm = document.querySelector('form[aria-label="Ảnh sản phẩm"]');
    const fileInput = imageForm.querySelector('input[type="file"]');

    const f1 = new window.File(['one'], 'gpu-1.png', { type: 'image/png' });
    const f2 = new window.File(['two'], 'gpu-2.webp', { type: 'image/webp' });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [f1, f2], configurable: true });
      fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();

    // Attempt saving before upload -> blocked with alert
    await click(button('Lưu ảnh', imageForm));
    assert.equal(requests.some(item => item.method === 'put' && item.url.endsWith('/images')), false);
    assert.equal(
      imageForm.querySelector('[role="alert"]')?.textContent?.trim(),
      'Còn ảnh chưa tải lên. Hãy bấm Tải ảnh lên hoặc bỏ ảnh đó.',
    );

    await act(async () => {
      button('Tải ảnh lên', imageForm)?.click();
    });
    await settle();

    // Save and Add buttons are locked while uploading and 2nd file has not started yet
    assert.equal(button('Thêm ảnh', imageForm)?.disabled, true);
    assert.equal(button('Lưu ảnh', imageForm)?.disabled, true);
    assert.deepEqual(uploadedNames, ['gpu-1.png']);

    await act(async () => { uploadResolvers.shift()(); });
    await settle();
    assert.deepEqual(uploadedNames, ['gpu-1.png', 'gpu-2.webp']);
    assert.equal(button('Thêm ảnh', imageForm)?.disabled, true);
    assert.equal(button('Lưu ảnh', imageForm)?.disabled, true);

    await act(async () => { uploadResolvers.shift()(); });
    await settle();

    // Uploaded images added to list with first as primary, pending alert cleared, and NOT auto-saved yet
    assert.equal(imageForm.querySelector('[role="alert"]'), null);
    assert.equal(button('Thêm ảnh', imageForm)?.disabled, false);
    assert.equal(button('Lưu ảnh', imageForm)?.disabled, false);
    assert.equal(requests.some(item => item.method === 'put' && item.url.endsWith('/images')), false);
    const urlInputs = [...imageForm.querySelectorAll('input[type="url"]')];
    assert.deepEqual(urlInputs.map(el => el.value), [
      'https://cdn.example.com/gpu-1.png',
      'https://cdn.example.com/gpu-2.webp',
    ]);
    const radios = [...imageForm.querySelectorAll('input[type="radio"][name="primary-image"]')];
    assert.equal(radios[0].checked, true);
    assert.equal(radios[1].checked, false);

    await click(button('Lưu ảnh', imageForm));
    await waitFor(() => requests.some(item => item.method === 'put' && item.url.endsWith('/images')));
    const putReq = requests.find(item => item.method === 'put' && item.url.endsWith('/images'));
    assert.deepEqual(JSON.parse(putReq.data), {
      items: [
        { variantId: null, imageUrl: 'https://cdn.example.com/gpu-1.png', primaryImage: true, sortOrder: 1 },
        { variantId: null, imageUrl: 'https://cdn.example.com/gpu-2.webp', primaryImage: false, sortOrder: 2 },
      ],
    });
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});

test('product image upload enforces 50-image limit before sending and keeps selected files on mid-batch error', async () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = () => 'blob:https://localhost/limit-preview';
  URL.revokeObjectURL = () => {};

  images = Array.from({ length: 48 }, (_, index) => ({
    id: index + 1,
    variantId: null,
    imageUrl: `https://example.com/img-${index + 1}.png`,
    primaryImage: index === 0,
    sortOrder: index + 1,
  }));

  let uploadCalls = 0;
  let failSecond = true;
  uploadHandler = async (config) => {
    uploadCalls += 1;
    const file = config.data.get('file');
    if (failSecond && file.name === 'two.png') {
      throw {
        isAxiosError: true,
        config,
        response: { status: 400, data: { error: { code: 'VALIDATION_ERROR', message: 'Ảnh thứ hai không hợp lệ.' } } },
      };
    }
    return {
      config,
      data: { success: true, data: { url: `https://cdn.example.com/${file.name}` } },
      status: 200,
      statusText: 'OK',
      headers: {},
    };
  };

  try {
    await mount('/admin/products/1', h(Editor), '/admin/products/:id');
    await waitFor(() => button('Lưu ảnh'));
    const imageForm = document.querySelector('form[aria-label="Ảnh sản phẩm"]');
    const fileInput = imageForm.querySelector('input[type="file"]');

    // 48 existing + 3 selected = 51 -> blocked before sending any request, reports remaining 2
    const f1 = new window.File(['1'], 'one.png', { type: 'image/png' });
    const f2 = new window.File(['2'], 'two.png', { type: 'image/png' });
    const f3 = new window.File(['3'], 'three.png', { type: 'image/png' });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [f1, f2, f3], configurable: true });
      fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();

    await click(button('Tải ảnh lên', imageForm));
    assert.equal(uploadCalls, 0);
    assert.match(imageForm.querySelector('[role="alert"]')?.textContent ?? '', /50.*2 ảnh/);
    assert.equal(imageForm.querySelectorAll('ul li').length, 3);

    // Remove 3rd file so 48 + 2 = 50 -> 1st succeeds, 2nd fails -> keeps selected files for retry
    const removeButtons = [...imageForm.querySelectorAll('ul li button')];
    await click(removeButtons[2]);
    assert.equal(imageForm.querySelectorAll('ul li').length, 2);

    await click(button('Tải ảnh lên', imageForm));
    assert.equal(uploadCalls, 2);
    assert.equal(imageForm.querySelector('[role="alert"]')?.textContent?.trim(), 'Ảnh thứ hai không hợp lệ.');
    assert.equal(imageForm.querySelectorAll('ul li').length, 2);
    assert.equal(imageForm.querySelectorAll('input[type="url"]').length, 48);

    // Retry succeeds and appends both images to reach 50
    failSecond = false;
    await click(button('Tải ảnh lên', imageForm));
    assert.equal(imageForm.querySelectorAll('ul li').length, 0);
    assert.equal(imageForm.querySelectorAll('input[type="url"]').length, 50);
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});

test('product image upload preserves user edits made while upload is in progress', async () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = () => 'blob:https://localhost/concurrent-preview';
  URL.revokeObjectURL = () => {};

  images = [
    { id: 101, variantId: null, imageUrl: 'https://example.com/original.png', primaryImage: true, sortOrder: 1 },
  ];
  let resolveUpload;
  uploadHandler = (config) => new Promise((resolve) => {
    resolveUpload = () => resolve({
      config,
      data: { success: true, data: { url: 'https://cdn.example.com/fresh.png' } },
      status: 200,
      statusText: 'OK',
      headers: {},
    });
  });

  try {
    await mount('/admin/products/1', h(Editor), '/admin/products/:id');
    await waitFor(() => document.querySelector('form[aria-label="Ảnh sản phẩm"] input[type="url"]'));
    const imageForm = document.querySelector('form[aria-label="Ảnh sản phẩm"]');
    const fileInput = imageForm.querySelector('input[type="file"]');

    const file = new window.File(['img'], 'fresh.png', { type: 'image/png' });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
      fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();

    await act(async () => {
      button('Tải ảnh lên', imageForm)?.click();
    });
    await settle();

    // User edits existing image URL while upload is still in flight
    const existingInput = imageForm.querySelector('input[type="url"]');
    await setValue(existingInput, 'https://example.com/edited-during-upload.png');

    await act(async () => { resolveUpload(); });
    await settle();

    const urls = [...imageForm.querySelectorAll('input[type="url"]')].map(el => el.value);
    assert.deepEqual(urls, [
      'https://example.com/edited-during-upload.png',
      'https://cdn.example.com/fresh.png',
    ]);
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});

test('brand dialog logo upload locks save and dialog close while uploading, preserves typed fields, updates preview, and submits logoUrl', async () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = () => 'blob:https://localhost/brand-upload';
  URL.revokeObjectURL = () => {};

  let resolveUpload;
  uploadHandler = (config) => {
    assert.equal(config.data instanceof FormData, true);
    return new Promise((resolve) => {
      resolveUpload = () => resolve({
        config,
        data: { success: true, data: { url: 'https://cdn.example.com/cm-logo.png' } },
        status: 200,
        statusText: 'OK',
        headers: {},
      });
    });
  };

  try {
    await mount('/admin/brands', h(Reference, { kind: 'brands' }));
    await waitFor(() => button('Thêm thương hiệu'));
    await click(button('Thêm thương hiệu'));

    const dialog = document.querySelector('dialog');
    const form = dialog.querySelector('form');
    const fileInput = dialog.querySelector('input[type="file"]');

    const logoFile = new window.File(['logo'], 'cm-logo.png', { type: 'image/png' });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [logoFile], configurable: true });
      fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();

    await act(async () => {
      button('Tải ảnh lên', dialog)?.click();
    });
    await settle();

    // Save and Cancel locked, Escape/cancel cannot close dialog while uploading
    assert.equal(button('Lưu thương hiệu', form)?.disabled, true);
    assert.equal(button('Hủy', form)?.disabled, true);
    await act(async () => {
      document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      dialog.dispatchEvent(new window.Event('cancel', { cancelable: true }));
    });
    await settle();
    assert.equal(document.querySelector('dialog'), dialog);

    // User types name and slug while logo is uploading
    await setValue(field(form, 'Tên'), 'Cooler Master');
    await setValue(field(form, 'Đường dẫn'), 'cooler-master');

    await act(async () => { resolveUpload(); });
    await settle();

    // Name & slug preserved, logoUrl filled, preview updated, actions unlocked
    assert.equal(field(form, 'Tên').value, 'Cooler Master');
    assert.equal(field(form, 'Đường dẫn').value, 'cooler-master');
    assert.equal(field(form, 'Địa chỉ logo').value, 'https://cdn.example.com/cm-logo.png');
    assert.equal(dialog.querySelector('img.h-16.w-16')?.getAttribute('src'), 'https://cdn.example.com/cm-logo.png');
    assert.equal(button('Lưu thương hiệu', form)?.disabled, false);

    await click(button('Lưu thương hiệu', form));
    await waitFor(() => requests.some(item => item.method === 'post' && item.url === '/admin/brands'));
    const postReq = requests.find(item => item.method === 'post' && item.url === '/admin/brands');
    assert.deepEqual(JSON.parse(postReq.data), {
      name: 'Cooler Master',
      slug: 'cooler-master',
      logoUrl: 'https://cdn.example.com/cm-logo.png',
      active: true,
    });
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});

test('503 MEDIA_STORAGE_UNAVAILABLE shows server error and still allows manual URL entry for products and brands', async () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = () => 'blob:https://localhost/503-preview';
  URL.revokeObjectURL = () => {};

  uploadHandler = async (config) => {
    throw {
      isAxiosError: true,
      config,
      response: {
        status: 503,
        data: { error: { code: 'MEDIA_STORAGE_UNAVAILABLE', message: 'Dịch vụ lưu trữ ảnh chưa được cấu hình.' } },
      },
    };
  };

  try {
    // Product editor fallback to manual URL
    await mount('/admin/products/1', h(Editor), '/admin/products/:id');
    await waitFor(() => button('Lưu ảnh'));
    const imageForm = document.querySelector('form[aria-label="Ảnh sản phẩm"]');
    const productFileInput = imageForm.querySelector('input[type="file"]');

    await act(async () => {
      Object.defineProperty(productFileInput, 'files', {
        value: [new window.File(['img'], 'cpu.png', { type: 'image/png' })],
        configurable: true,
      });
      productFileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();

    await click(button('Tải ảnh lên', imageForm));
    assert.equal(
      imageForm.querySelector('[role="alert"]')?.textContent?.trim(),
      'Dịch vụ lưu trữ ảnh chưa được cấu hình.',
    );
    assert.ok(imageForm.textContent.includes('cpu.png'));

    await click(button('Bỏ', imageForm));
    await click(button('Thêm ảnh', imageForm));
    await setValue(field(imageForm, 'Địa chỉ ảnh'), 'https://example.com/manual-cpu.png');
    await click(button('Lưu ảnh', imageForm));
    await waitFor(() => images.length === 1);
    assert.equal(images[0].imageUrl, 'https://example.com/manual-cpu.png');

    // Brand dialog fallback to manual URL
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    await mount('/admin/brands', h(Reference, { kind: 'brands' }));
    await waitFor(() => button('Thêm thương hiệu'));
    await click(button('Thêm thương hiệu'));
    const dialog = document.querySelector('dialog');
    const brandForm = dialog.querySelector('form');
    const brandFileInput = dialog.querySelector('input[type="file"]');

    await act(async () => {
      Object.defineProperty(brandFileInput, 'files', {
        value: [new window.File(['logo'], 'brand.png', { type: 'image/png' })],
        configurable: true,
      });
      brandFileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();

    await click(button('Tải ảnh lên', dialog));
    assert.equal(
      dialog.querySelector('[role="alert"]')?.textContent?.trim(),
      'Dịch vụ lưu trữ ảnh chưa được cấu hình.',
    );
    assert.ok(dialog.textContent.includes('brand.png'));

    await click(button('Bỏ', dialog));
    await setValue(field(brandForm, 'Tên'), 'Gigabyte');
    await setValue(field(brandForm, 'Đường dẫn'), 'gigabyte');
    await setValue(field(brandForm, 'Địa chỉ logo'), 'https://example.com/gigabyte.png');
    await click(button('Lưu thương hiệu', brandForm));
    await waitFor(() => requests.some(item => item.method === 'post' && item.url === '/admin/brands'));
    const postReq = requests.find(item => item.method === 'post' && item.url === '/admin/brands');
    assert.deepEqual(JSON.parse(postReq.data), {
      name: 'Gigabyte',
      slug: 'gigabyte',
      logoUrl: 'https://example.com/gigabyte.png',
      active: true,
    });
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});

test('brand dialog clears pending logo error on upload or cancel, allows cancel when idle, and resets state across dialog opens', async () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = () => 'blob:https://localhost/brand-guard';
  URL.revokeObjectURL = () => {};

  const brandItems = [
    { id: 20, name: 'Intel', slug: 'intel', logoUrl: null, active: true, productCount: 2 },
    { id: 21, name: 'AMD', slug: 'amd', logoUrl: null, active: true, productCount: 1 },
  ];
  const baseAdapter = api.defaults.adapter;
  api.defaults.adapter = async config => {
    const reqPath = config.url.split('?')[0];
    if (reqPath === '/admin/brands' && config.method === 'get') {
      requests.push(config);
      return { config, data: { success: true, data: brandItems }, status: 200, statusText: 'OK', headers: {} };
    }
    if (reqPath === '/admin/brands/21' && config.method === 'put') {
      requests.push(config);
      const data = JSON.parse(config.data);
      brandItems[1] = { ...brandItems[1], ...data };
      return { config, data: { success: true, data: brandItems[1] }, status: 200, statusText: 'OK', headers: {} };
    }
    return baseAdapter(config);
  };

  uploadHandler = async (config) => ({
    config,
    data: { success: true, data: { url: 'https://cdn.example.com/amd-logo.png' } },
    status: 200,
    statusText: 'OK',
    headers: {},
  });

  try {
    await mount('/admin/brands', h(Reference, { kind: 'brands' }));
    await waitFor(() => document.querySelectorAll('tbody tr').length === 2);

    // Open Intel edit dialog, pick logo without uploading, click save -> blocked with alert
    const rows = [...document.querySelectorAll('tbody tr')];
    await click(button('Sửa', rows[0]));
    const firstDialog = document.querySelector('dialog');
    assert.ok(firstDialog && firstDialog.open);
    const firstFileInput = firstDialog.querySelector('input[type="file"]');
    await act(async () => {
      Object.defineProperty(firstFileInput, 'files', {
        value: [new window.File(['intel'], 'intel.png', { type: 'image/png' })],
        configurable: true,
      });
      firstFileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();

    await click(button('Lưu thương hiệu', firstDialog));
    assert.equal(requests.some(item => item.method === 'put' || item.method === 'post'), false);
    assert.equal(
      firstDialog.querySelector('[role="alert"]')?.textContent?.trim(),
      'Còn ảnh chưa tải lên. Hãy bấm Tải ảnh lên hoặc bỏ ảnh đó.',
    );

    // Clicking Cancel closes dialog normally when not uploading
    assert.equal(button('Hủy', firstDialog)?.disabled, false);
    await click(button('Hủy', firstDialog));
    assert.equal(document.querySelector('dialog'), null);

    // Opening another brand (AMD) has no stale error; saving after upload succeeds
    const updatedRows = [...document.querySelectorAll('tbody tr')];
    await click(button('Sửa', updatedRows[1]));
    const secondDialog = document.querySelector('dialog');
    assert.ok(secondDialog && secondDialog.open);
    assert.equal(secondDialog.querySelector('[role="alert"]'), null);

    const secondFileInput = secondDialog.querySelector('input[type="file"]');
    await act(async () => {
      Object.defineProperty(secondFileInput, 'files', {
        value: [new window.File(['amd'], 'amd.png', { type: 'image/png' })],
        configurable: true,
      });
      secondFileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();

    await click(button('Lưu thương hiệu', secondDialog));
    assert.equal(requests.some(item => item.method === 'put'), false);
    assert.equal(
      secondDialog.querySelector('[role="alert"]')?.textContent?.trim(),
      'Còn ảnh chưa tải lên. Hãy bấm Tải ảnh lên hoặc bỏ ảnh đó.',
    );

    await click(button('Tải ảnh lên', secondDialog));
    await waitFor(() => secondDialog.querySelector('[role="alert"]') === null);
    await click(button('Lưu thương hiệu', secondDialog));
    await waitFor(() => requests.some(item => item.method === 'put' && item.url === '/admin/brands/21'));
    const putReq = requests.find(item => item.method === 'put' && item.url === '/admin/brands/21');
    assert.equal(putReq.data.includes('blob:'), false);
    assert.deepEqual(JSON.parse(putReq.data), {
      name: 'AMD',
      slug: 'amd',
      logoUrl: 'https://cdn.example.com/amd-logo.png',
      active: true,
    });
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});
