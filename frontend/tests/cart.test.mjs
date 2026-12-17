import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError } from 'axios';

let dom, server, createRoot, root, client, cartLib, guestStoreMod, AuthContext, Cart, MainLayout, AddToCartButton, api, requests;

const settle = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 25)); }); };

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/cart' });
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
  cartLib = await server.ssrLoadModule('/src/lib/cart.ts');
  guestStoreMod = await server.ssrLoadModule('/src/stores/guestCartStore.ts');
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
  ({ Cart } = await server.ssrLoadModule('/src/pages/Cart.tsx'));
  ({ MainLayout } = await server.ssrLoadModule('/src/layouts/MainLayout.tsx'));
  ({ AddToCartButton } = await server.ssrLoadModule('/src/components/AddToCartButton.tsx'));
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
});

after(async () => {
  await server?.close();
  dom?.window.close();
});

beforeEach(async () => {
  requests = [];
  window.localStorage.clear();
  await guestStoreMod.useGuestCartStore.getState().clear();
  guestStoreMod.useGuestCartStore.getState().clearPersistentWarnings();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  root = createRoot(document.getElementById('root'));
  api.defaults.adapter = async (config) => {
    requests.push(config);
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: { success: true, data: cartLib.EMPTY_CART },
    };
  };
});

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  client?.clear();
});

const token = async () => 'cust-jwt';

const sampleItem = (overrides = {}) => ({
  cartItemId: 11,
  variantId: 100,
  productId: 10,
  productName: 'AMD Ryzen 7 7800X3D',
  productSlug: 'amd-ryzen-7-7800x3d',
  variantName: 'Box Chính hãng',
  sku: 'AMD-7800X3D-BOX',
  listPrice: 10990000,
  salePrice: 9890000,
  quantity: 2,
  availableStock: 5,
  lineListTotal: 21980000,
  lineDiscount: 2200000,
  lineSubtotal: 19780000,
  imageUrl: 'https://img/cpu.png',
  available: true,
  statusMessage: null,
  ...overrides,
});

const sampleCart = (overrides = {}) => ({
  cartId: 1,
  items: [sampleItem()],
  originalSubtotal: 21980000,
  productDiscount: 2200000,
  subtotalAmount: 19780000,
  totalItems: 2,
  hasUnavailableItems: false,
  warnings: [],
  ...overrides,
});

async function mount(element, auth = {}, initialEntries = ['/cart']) {
  const authValue = {
    isConfigured: true,
    isLoaded: true,
    isSignedIn: false,
    isAdmin: false,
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

test('cart API client sends contract methods, paths, bodies and auth headers', async () => {
  await cartLib.fetchCart(token);
  await cartLib.addCartItem(token, 100, 2);
  await cartLib.updateCartItem(token, 11, 3);
  await cartLib.removeCartItem(token, 11);
  await cartLib.syncGuestCart(token, [{ variantId: 100, quantity: 2 }], 'sync-batch-1');
  await cartLib.quoteGuestCart([{ variantId: 100, quantity: 2 }]);
  await cartLib.fetchProductVariants(10);

  assert.deepEqual(
    requests.map((r) => [r.method?.toUpperCase(), r.url, r.headers.get('Authorization') ?? null]),
    [
      ['GET', '/cart', 'Bearer cust-jwt'],
      ['POST', '/cart/items', 'Bearer cust-jwt'],
      ['PATCH', '/cart/items/11', 'Bearer cust-jwt'],
      ['DELETE', '/cart/items/11', 'Bearer cust-jwt'],
      ['POST', '/cart/sync', 'Bearer cust-jwt'],
      ['POST', '/cart/quote', null],
      ['GET', '/products/10/variants', null],
    ],
  );
  assert.deepEqual(JSON.parse(requests[1].data), { variantId: 100, quantity: 2 });
  assert.deepEqual(JSON.parse(requests[2].data), { quantity: 3 });
  assert.deepEqual(JSON.parse(requests[4].data), { syncId: 'sync-batch-1', items: [{ variantId: 100, quantity: 2 }] });
});

test('parsePositiveInt and isSafeImageUrl reject malformed quantities and unsafe URLs', () => {
  assert.deepEqual(cartLib.parsePositiveInt('5'), { ok: true, value: 5 });
  assert.deepEqual(cartLib.parsePositiveInt(' 12 '), { ok: true, value: 12 });
  assert.deepEqual(cartLib.parsePositiveInt('0'), { ok: false, reason: 'invalid' });
  assert.deepEqual(cartLib.parsePositiveInt('-3'), { ok: false, reason: 'invalid' });
  assert.deepEqual(cartLib.parsePositiveInt('2.5'), { ok: false, reason: 'invalid' });
  assert.deepEqual(cartLib.parsePositiveInt('2abc'), { ok: false, reason: 'invalid' });
  assert.deepEqual(cartLib.parsePositiveInt(''), { ok: false, reason: 'invalid' });
  assert.deepEqual(cartLib.parsePositiveInt('999999999999'), { ok: false, reason: 'overflow' });

  assert.equal(cartLib.isSafeImageUrl('https://cdn.soopi.vn/a.png'), true);
  assert.equal(cartLib.isSafeImageUrl('/images/a.png'), true);
  assert.equal(cartLib.isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(cartLib.isSafeImageUrl(null), false);
});

test('parseCartError branches by backend error.code and reports currentInCart & limit errors', () => {
  const mkError = (status, code, metadata) => new AxiosError(
    'err',
    'ERR_BAD_REQUEST',
    undefined,
    undefined,
    { status, statusText: 'Err', headers: {}, config: {}, data: { success: false, error: { code, message: 'raw', metadata } } },
  );

  const overStock = cartLib.parseCartError(mkError(409, 'CART_EXCEEDS_STOCK', { availableStock: 3 }));
  assert.equal(overStock.code, 'CART_EXCEEDS_STOCK');
  assert.equal(overStock.availableStock, 3);
  assert.match(overStock.message, /Chỉ còn 3 sản phẩm trong kho/);

  const alreadyAtMax = cartLib.parseCartError(mkError(409, 'CART_EXCEEDS_STOCK', { availableStock: 5, currentInCart: 5 }));
  assert.match(alreadyAtMax.message, /đã có tối đa 5 sản phẩm này trong giỏ/);

  const zeroStock = cartLib.parseCartError(mkError(409, 'CART_EXCEEDS_STOCK', { availableStock: 0 }));
  assert.equal(zeroStock.availableStock, 0);
  assert.match(zeroStock.message, /hết hàng/);

  const inactive = cartLib.parseCartError(mkError(422, 'CART_ITEM_INACTIVE'));
  assert.equal(inactive.code, 'CART_ITEM_INACTIVE');
  assert.match(inactive.message, /ngừng kinh doanh/);

  const limit = cartLib.parseCartError(mkError(422, 'CART_LIMIT_EXCEEDED'));
  assert.match(limit.message, /tối đa 50 loại sản phẩm/);

  const forbidden = cartLib.parseCartError(mkError(403, 'AUTH_FORBIDDEN'));
  assert.match(forbidden.message, /Customer/);
});

test('guest cart store accumulates quantities, blocks exceeding stock, enforces max items and syncs from storage', async () => {
  const store = guestStoreMod.useGuestCartStore;
  assert.deepEqual(await store.getState().addEntry(100, 2, 3), { ok: true });
  assert.equal(guestStoreMod.guestCartTotalItems(store.getState().entries), 2);

  const blocked = await store.getState().addEntry(100, 2, 3);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.availableStock, 3);
  assert.match(blocked.message, /đang có 2 sản phẩm trong giỏ/);
  assert.equal(store.getState().entries[0].quantity, 2);

  assert.equal((await store.getState().setEntryQuantity(100, 3, 3)).ok, true);
  assert.equal(store.getState().entries[0].quantity, 3);

  // Cross-tab storage sync updates in-memory state when another tab writes localStorage.
  window.localStorage.setItem(guestStoreMod.GUEST_CART_STORAGE_KEY, JSON.stringify([{ variantId: 202, quantity: 4 }]));
  store.getState().syncFromStorage();
  assert.deepEqual(store.getState().entries, [{ variantId: 202, quantity: 4 }]);

  await store.getState().removeEntry(202);
  assert.equal(store.getState().entries.length, 0);
});

test('renders empty customer cart with link to products', async () => {
  await mount(
    h(Routes, null, h(Route, { path: '/cart', element: h(Cart) })),
    { isSignedIn: true, role: 'CUSTOMER', currentUserId: 1 },
  );
  const text = document.body.textContent ?? '';
  assert.match(text, /Giỏ hàng của bạn đang trống/);
  assert.match(text, /Khám phá sản phẩm/);
});

test('renders customer cart items, discounts, stock status, updates quantity and rejects invalid input', async () => {
  let current = sampleCart();
  api.defaults.adapter = async (config) => {
    requests.push(config);
    if (config.method === 'patch' && config.url === '/cart/items/11') {
      const { quantity } = JSON.parse(config.data);
      current = sampleCart({
        items: [sampleItem({ quantity, lineSubtotal: 9890000 * quantity, lineListTotal: 10990000 * quantity })],
        subtotalAmount: 9890000 * quantity,
        originalSubtotal: 10990000 * quantity,
        productDiscount: 1100000 * quantity,
        totalItems: quantity,
      });
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: current } };
  };

  await mount(
    h(Routes, null, h(Route, { path: '/cart', element: h(Cart) })),
    { isSignedIn: true, role: 'CUSTOMER', currentUserId: 1 },
  );

  const html = document.getElementById('root').innerHTML;
  assert.match(html, /AMD Ryzen 7 7800X3D/);
  assert.match(html, /AMD-7800X3D-BOX/);
  assert.match(html, /9\.890\.000/);
  assert.match(html, /19\.780\.000/);
  assert.match(html, /2\.200\.000/);
  assert.match(html, /Còn 5 sản phẩm trong kho/);
  assert.ok(document.querySelector('a[href="/checkout"]'));

  const plusBtn = document.querySelector('button[aria-label="Tăng số lượng AMD Ryzen 7 7800X3D"]');
  assert.ok(plusBtn);
  await act(async () => { plusBtn.click(); });
  await settle();

  assert.ok(requests.some((r) => r.method === 'patch' && r.url === '/cart/items/11'));
  assert.match(document.body.textContent ?? '', /29\.670\.000/);

  // Typing invalid quantity "0" shows an explicit inline error instead of silently reverting.
  const input = document.querySelector('input[aria-label="Số lượng AMD Ryzen 7 7800X3D"]');
  assert.ok(input);
  const valueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    valueSetter.call(input, '0');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await act(async () => {
    input.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
  });
  await settle();
  assert.match(document.body.textContent ?? '', /Số lượng phải là số nguyên lớn hơn hoặc bằng 1/);
});

test('disables checkout button natively and offers quick stock cap adjustment when item exceeds live stock', async () => {
  api.defaults.adapter = async (config) => ({
    config,
    status: 200,
    statusText: 'OK',
    headers: {},
    data: {
      success: true,
      data: sampleCart({
        hasUnavailableItems: true,
        items: [sampleItem({ quantity: 5, availableStock: 2, available: false, statusMessage: 'Chỉ còn 2 sản phẩm trong kho' })],
        warnings: [{ variantId: 100, code: 'CART_EXCEEDS_STOCK', message: 'AMD Ryzen 7 7800X3D chỉ còn 2 sản phẩm trong kho', availableStock: 2 }],
      }),
    },
  });

  await mount(
    h(Routes, null, h(Route, { path: '/cart', element: h(Cart) })),
    { isSignedIn: true, role: 'CUSTOMER', currentUserId: 1 },
  );

  const text = document.body.textContent ?? '';
  assert.match(text, /Chỉ còn 2 sản phẩm trong kho/);
  assert.match(text, /Đặt về tối đa \(2\)/);
  const disabledCheckout = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Tiến hành đặt hàng');
  assert.ok(disabledCheckout?.disabled);
  assert.equal(document.querySelector('a[href="/checkout"]'), null);
});

test('locked account or failed profile blocks AddToCartButton, shows error on /cart and never writes guest cart', async () => {
  const lockedAuth = {
    isSignedIn: true,
    role: undefined,
    profileError: 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ hỗ trợ.',
  };

  await mount(h(AddToCartButton, { productId: 10, variantId: 100, availableStock: 5, inStock: true }), lockedAuth, ['/products']);
  const btn = document.querySelector('button');
  assert.equal(btn?.disabled, true);
  assert.equal(guestStoreMod.useGuestCartStore.getState().entries.length, 0);

  await mount(h(Routes, null, h(Route, { path: '/cart', element: h(Cart) })), lockedAuth, ['/cart']);
  assert.match(document.body.textContent ?? '', /Tài khoản của bạn đã bị khóa/);
  assert.doesNotMatch(document.body.textContent ?? '', /Giỏ hàng của bạn đang trống/);
});

test('isolates customer cart cache per currentUserId when switching accounts', async () => {
  api.defaults.adapter = async (config) => {
    requests.push(config);
    const data = requests.length === 1 ? sampleCart() : cartLib.EMPTY_CART;
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data } };
  };

  await mount(
    h(Routes, null, h(Route, { path: '/cart', element: h(Cart) })),
    { isSignedIn: true, role: 'CUSTOMER', currentUserId: 1 },
  );
  assert.match(document.body.textContent ?? '', /AMD Ryzen 7 7800X3D/);

  await mount(
    h(Routes, null, h(Route, { path: '/cart', element: h(Cart) })),
    { isSignedIn: true, role: 'CUSTOMER', currentUserId: 2 },
  );
  assert.match(document.body.textContent ?? '', /Giỏ hàng của bạn đang trống/);
  assert.doesNotMatch(document.body.textContent ?? '', /AMD Ryzen 7 7800X3D/);
});

test('prunes hidden/deleted items from guest localStorage while keeping user-facing warning', async () => {
  await guestStoreMod.useGuestCartStore.getState().replaceEntries([{ variantId: 999, quantity: 1 }]);
  api.defaults.adapter = async (config) => {
    requests.push(config);
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: {
        success: true,
        data: {
          ...cartLib.EMPTY_CART,
          warnings: [{ variantId: 999, code: 'CART_ITEM_INACTIVE', message: 'Một sản phẩm trong giỏ tạm đã ngừng kinh doanh hoặc không còn tồn tại', availableStock: 0 }],
        },
      },
    };
  };

  await mount(
    h(Routes, null, h(Route, { path: '/cart', element: h(Cart) })),
    { isConfigured: false, isSignedIn: false, role: undefined },
  );

  assert.equal(guestStoreMod.useGuestCartStore.getState().entries.length, 0);
  assert.match(document.body.textContent ?? '', /đã ngừng kinh doanh hoặc không còn tồn tại/);
});

test('MainLayout syncs guest cart before GET /cart and preserves sync warnings', async () => {
  await guestStoreMod.useGuestCartStore.getState().replaceEntries([{ variantId: 100, quantity: 5 }]);

  await mount(
    h(Routes, null, h(Route, { path: '/', element: h(MainLayout) })),
    { isConfigured: false, isSignedIn: false, role: undefined },
    ['/'],
  );
  assert.equal(document.querySelector('span[aria-label="5 sản phẩm trong giỏ"]')?.textContent, '5');

  api.defaults.adapter = async (config) => {
    requests.push(config);
    if (config.url === '/cart/sync') {
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: {
          success: true,
          data: sampleCart({
            totalItems: 3,
            items: [sampleItem({ quantity: 3, availableStock: 3 })],
            warnings: [{ variantId: 100, code: 'CART_EXCEEDS_STOCK', message: 'AMD Ryzen 7 7800X3D chỉ còn 3 sản phẩm trong kho, đã điều chỉnh số lượng', availableStock: 3 }],
          }),
        },
      };
    }
    // Subsequent GET /cart returns no warnings, simulating a fresh read after sync.
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: { success: true, data: sampleCart({ totalItems: 3, items: [sampleItem({ quantity: 3, availableStock: 3 })], warnings: [] }) },
    };
  };

  await mount(
    h(Routes, null, h(Route, { path: '/', element: h(MainLayout) }, h(Route, { path: 'cart', element: h(Cart) }))),
    { isConfigured: false, isSignedIn: true, role: 'CUSTOMER', currentUserId: 7 },
    ['/cart'],
  );

  assert.equal(requests[0].url, '/cart/sync');
  assert.equal(guestStoreMod.useGuestCartStore.getState().entries.length, 0);
  assert.match(document.body.textContent ?? '', /đã điều chỉnh số lượng/);
});

test('sync preserves SKU added by another tab while POST /cart/sync is in flight and syncs it next', async () => {
  await guestStoreMod.useGuestCartStore.getState().replaceEntries([{ variantId: 100, quantity: 2 }]);

  let releaseFirstSync;
  const firstSyncStarted = new Promise((resolve) => {
    let syncCallCount = 0;
    api.defaults.adapter = async (config) => {
      requests.push(config);
      if (config.url === '/cart/sync') {
        syncCallCount += 1;
        if (syncCallCount === 1) {
          resolve();
          await new Promise((done) => { releaseFirstSync = done; });
          return {
            config,
            status: 200,
            statusText: 'OK',
            headers: {},
            data: { success: true, data: sampleCart() },
          };
        }
        return {
          config,
          status: 200,
          statusText: 'OK',
          headers: {},
          data: {
            success: true,
            data: sampleCart({
              totalItems: 3,
              items: [
                sampleItem(),
                sampleItem({ cartItemId: 12, variantId: 202, sku: 'RAM-32GB', productName: 'Kingston Fury 32GB', quantity: 1 }),
              ],
            }),
          },
        };
      }
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: sampleCart() } };
    };
  });

  await act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, {
          value: {
            isConfigured: false,
            isLoaded: true,
            isSignedIn: true,
            isAdmin: false,
            role: 'CUSTOMER',
            currentUserId: 9,
            profileError: null,
            retryProfile: () => {},
            isRetryingProfile: false,
            getToken: token,
          },
        },
        h(MemoryRouter, { initialEntries: ['/cart'] },
          h(Routes, null, h(Route, { path: '/', element: h(MainLayout) }, h(Route, { path: 'cart', element: h(Cart) })))))),
    );
  });

  await firstSyncStarted;

  // Simulate another browser tab adding SKU 202 while the first POST /cart/sync is still in flight.
  await act(async () => {
    window.localStorage.setItem(
      guestStoreMod.GUEST_CART_STORAGE_KEY,
      JSON.stringify([{ variantId: 100, quantity: 2 }, { variantId: 202, quantity: 1 }]),
    );
    window.dispatchEvent(new window.StorageEvent('storage', { key: guestStoreMod.GUEST_CART_STORAGE_KEY }));
  });

  await act(async () => { releaseFirstSync(); });
  await settle();
  await settle();

  const syncRequests = requests.filter((r) => r.url === '/cart/sync');
  assert.equal(syncRequests.length, 2);
  const firstPayload = JSON.parse(syncRequests[0].data);
  const secondPayload = JSON.parse(syncRequests[1].data);
  assert.deepEqual(firstPayload.items, [{ variantId: 100, quantity: 2 }]);
  assert.deepEqual(secondPayload.items, [{ variantId: 202, quantity: 1 }]);
  assert.ok(typeof firstPayload.syncId === 'string' && firstPayload.syncId.length > 0);
  assert.ok(typeof secondPayload.syncId === 'string' && secondPayload.syncId.length > 0);
  assert.notEqual(firstPayload.syncId, secondPayload.syncId);
  assert.equal(guestStoreMod.useGuestCartStore.getState().entries.length, 0);
  assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_STORAGE_KEY), null);
});

test('failed POST /cart/sync with successful empty GET /cart shows sync error alert and retries POST /cart/sync with same syncId', async () => {
  await guestStoreMod.useGuestCartStore.getState().replaceEntries([{ variantId: 100, quantity: 2 }]);

  let failSync = true;
  let serverCart = cartLib.EMPTY_CART;
  api.defaults.adapter = async (config) => {
    requests.push(config);
    if (config.url === '/cart/sync') {
      if (failSync) {
        throw new AxiosError('Network Error', 'ERR_NETWORK', config);
      }
      serverCart = sampleCart();
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: serverCart } };
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: serverCart } };
  };

  await mount(
    h(Routes, null, h(Route, { path: '/', element: h(MainLayout) }, h(Route, { path: 'cart', element: h(Cart) }))),
    { isConfigured: false, isSignedIn: true, role: 'CUSTOMER', currentUserId: 10 },
    ['/cart'],
  );

  const failedText = document.body.textContent ?? '';
  assert.match(failedText, /Chưa thể đồng bộ 2 sản phẩm từ giỏ hàng tạm/);
  assert.doesNotMatch(failedText, /Giỏ hàng của bạn đang trống/);
  assert.deepEqual(guestStoreMod.useGuestCartStore.getState().entries, [{ variantId: 100, quantity: 2 }]);

  const retryBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Thử đồng bộ lại');
  assert.ok(retryBtn, 'Expected retry sync button on /cart');

  failSync = false;
  await act(async () => { retryBtn.click(); });
  await settle();

  const syncRequests = requests.filter((r) => r.url === '/cart/sync');
  assert.equal(syncRequests.length, 2);
  const firstPayload = JSON.parse(syncRequests[0].data);
  const retryPayload = JSON.parse(syncRequests[1].data);
  assert.equal(retryPayload.syncId, firstPayload.syncId);
  assert.deepEqual(retryPayload.items, [{ variantId: 100, quantity: 2 }]);
  assert.equal(guestStoreMod.useGuestCartStore.getState().entries.length, 0);
  assert.match(document.body.textContent ?? '', /AMD Ryzen 7 7800X3D/);
  assert.doesNotMatch(document.body.textContent ?? '', /Chưa thể đồng bộ/);
});

test('two responses for the same syncId across tabs acknowledge only once and preserve newly added same-SKU units', async () => {
  const store = guestStoreMod.useGuestCartStore;
  await store.getState().replaceEntries([{ variantId: 100, quantity: 2 }]);

  // Tab 1 starts batch S1 for 2 units; Tab 2 shares localStorage and sends the same batch S1.
  const batchS1 = await store.getState().beginSyncBatch();
  assert.ok(batchS1);
  assert.deepEqual(batchS1.entries, [{ variantId: 100, quantity: 2 }]);
  const tab2BatchS1 = guestStoreMod.readStoredPendingSyncBatch();
  assert.deepEqual(tab2BatchS1, batchS1);

  // While both requests for S1 are in flight, 2 additional units of the SAME SKU 100 are added (total 4 in storage).
  window.localStorage.setItem(
    guestStoreMod.GUEST_CART_STORAGE_KEY,
    JSON.stringify([{ variantId: 100, quantity: 4 }]),
  );

  const warning = [{ variantId: 100, code: 'CART_EXCEEDS_STOCK', message: 'Đã điều chỉnh số lượng', availableStock: 3 }];

  // Response 1 (Tab 1) acknowledges S1: subtracts 2 -> leaves the 2 new units pending.
  const firstAck = await store.getState().acknowledgeSyncBatch(batchS1, warning);
  assert.equal(firstAck.applied, true);
  assert.deepEqual(firstAck.remaining, [{ variantId: 100, quantity: 2 }]);
  assert.deepEqual(guestStoreMod.readStoredGuestEntries(), [{ variantId: 100, quantity: 2 }]);
  assert.equal(guestStoreMod.readStoredPendingSyncBatch(), null);
  assert.ok(guestStoreMod.readStoredAckedSyncIds().includes(batchS1.syncId));

  // Response 2 (Tab 2) arrives for the SAME syncId S1: must be a no-op and MUST NOT delete the 2 new units!
  const secondAck = await store.getState().acknowledgeSyncBatch(tab2BatchS1, warning);
  assert.equal(secondAck.applied, false);
  assert.deepEqual(secondAck.remaining, [{ variantId: 100, quantity: 2 }]);
  assert.deepEqual(guestStoreMod.readStoredGuestEntries(), [{ variantId: 100, quantity: 2 }]);
  assert.equal(store.getState().persistentWarnings.length, 1);

  // Even after Tab 1 starts a brand-new batch S2 for the remaining 2 units, a late duplicate ack for S1
  // must neither subtract the 2 units nor clear batch S2 from storage.
  const batchS2 = await store.getState().beginSyncBatch();
  assert.ok(batchS2);
  assert.notEqual(batchS2.syncId, batchS1.syncId);
  assert.deepEqual(batchS2.entries, [{ variantId: 100, quantity: 2 }]);

  const lateDuplicateAck = await store.getState().acknowledgeSyncBatch(tab2BatchS1);
  assert.equal(lateDuplicateAck.applied, false);
  assert.deepEqual(guestStoreMod.readStoredGuestEntries(), [{ variantId: 100, quantity: 2 }]);
  assert.deepEqual(guestStoreMod.readStoredPendingSyncBatch(), batchS2);

  // Acknowledging S2 finally completes sync of the 2 new units.
  const s2Ack = await store.getState().acknowledgeSyncBatch(batchS2);
  assert.equal(s2Ack.applied, true);
  assert.deepEqual(s2Ack.remaining, []);
  assert.deepEqual(guestStoreMod.readStoredGuestEntries(), []);
});

test('tab B calling beginSyncBatch between tab A acknowledgeSyncBatch writes waits on shared cross-tab lock and never duplicates syncId', async () => {
  const tabA = guestStoreMod.createGuestCartStore();
  const tabB = guestStoreMod.createGuestCartStore();
  const tabC = guestStoreMod.createGuestCartStore();

  await tabA.getState().replaceEntries([{ variantId: 100, quantity: 2 }]);
  tabB.getState().syncFromStorage();
  tabC.getState().syncFromStorage();

  const batchS1 = await tabA.getState().beginSyncBatch();
  assert.ok(batchS1);
  assert.deepEqual(batchS1.entries, [{ variantId: 100, quantity: 2 }]);

  const events = [];
  let tabBPromise = null;
  let tabCPromise = null;
  let lockSeenBetweenWrites = false;

  const origSetItem = window.Storage.prototype.setItem;
  const origRemoveItem = window.Storage.prototype.removeItem;
  window.Storage.prototype.removeItem = function patchedRemoveItem(key) {
    origRemoveItem.call(this, key);
    if (key === guestStoreMod.GUEST_CART_STORAGE_KEY && !tabBPromise) {
      events.push('tabA:entries-written');
      lockSeenBetweenWrites = window.localStorage.getItem(guestStoreMod.GUEST_CART_SYNC_LOCK_KEY) !== null;
      events.push('tabB:begin-called');
      tabBPromise = tabB.getState().beginSyncBatch().then((result) => {
        events.push('tabB:begin-done');
        return result;
      });
    } else if (key === guestStoreMod.GUEST_CART_SYNC_BATCH_KEY) {
      events.push('tabA:pending-cleared');
    }
  };
  window.Storage.prototype.setItem = function patchedSetItem(key, value) {
    origSetItem.call(this, key, value);
    if (key === guestStoreMod.GUEST_CART_ACKED_SYNC_IDS_KEY && !tabCPromise) {
      events.push('tabA:acked-written');
      events.push('tabC:begin-called');
      tabCPromise = tabC.getState().beginSyncBatch().then((result) => {
        events.push('tabC:begin-done');
        return result;
      });
    }
  };

  let ackA;
  let batchB;
  let batchC;
  try {
    ackA = await tabA.getState().acknowledgeSyncBatch(batchS1);
    assert.ok(tabBPromise, 'Expected tab B to invoke beginSyncBatch between entries and acked writes');
    assert.ok(tabCPromise, 'Expected tab C to invoke beginSyncBatch between acked and pending-clear writes');
    [batchB, batchC] = await Promise.all([tabBPromise, tabCPromise]);
  } finally {
    window.Storage.prototype.setItem = origSetItem;
    window.Storage.prototype.removeItem = origRemoveItem;
  }

  assert.equal(lockSeenBetweenWrites, true);
  assert.deepEqual(ackA, { applied: true, remaining: [] });
  assert.equal(batchB, null);
  assert.equal(batchC, null);
  assert.ok(events.indexOf('tabB:begin-called') < events.indexOf('tabA:acked-written'));
  assert.ok(events.indexOf('tabC:begin-called') < events.indexOf('tabA:pending-cleared'));
  assert.ok(events.indexOf('tabA:pending-cleared') < events.indexOf('tabB:begin-done'));
  assert.ok(events.indexOf('tabA:pending-cleared') < events.indexOf('tabC:begin-done'));
  assert.deepEqual(guestStoreMod.readStoredGuestEntries(), []);
  assert.equal(guestStoreMod.readStoredPendingSyncBatch(), null);
  assert.ok(guestStoreMod.readStoredAckedSyncIds().includes(batchS1.syncId));
  assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_SYNC_LOCK_KEY), null);
});

test('tab B calling beginSyncBatch or duplicate acknowledgeSyncBatch mid-ack preserves only newly added units', async () => {
  const tabA = guestStoreMod.createGuestCartStore();
  const tabB = guestStoreMod.createGuestCartStore();
  const tabC = guestStoreMod.createGuestCartStore();

  await tabA.getState().replaceEntries([{ variantId: 100, quantity: 2 }]);
  const batchS1 = await tabA.getState().beginSyncBatch();
  assert.ok(batchS1);

  // Two additional units of SKU 100 arrive while S1 is in flight (4 total in storage).
  window.localStorage.setItem(
    guestStoreMod.GUEST_CART_STORAGE_KEY,
    JSON.stringify([{ variantId: 100, quantity: 4 }]),
  );
  tabB.getState().syncFromStorage();
  tabC.getState().syncFromStorage();

  let tabBDuplicateAckPromise = null;
  let tabCBeginPromise = null;
  let sawIntermediateUnackedState = false;

  const origSetItem = window.Storage.prototype.setItem;
  window.Storage.prototype.setItem = function patchedSetItem(key, value) {
    origSetItem.call(this, key, value);
    if (key === guestStoreMod.GUEST_CART_STORAGE_KEY && !tabBDuplicateAckPromise) {
      // At this exact moment entries are decremented to 2, while S1 is NOT yet in ackedSyncIds
      // and pendingSyncBatch is still S1. Without the shared cross-tab lock, tab B would subtract
      // another 2 units (losing the new units) and tab C would reuse stale S1 or be clobbered.
      sawIntermediateUnackedState =
        !guestStoreMod.readStoredAckedSyncIds().includes(batchS1.syncId) &&
        guestStoreMod.readStoredPendingSyncBatch()?.syncId === batchS1.syncId;
      tabBDuplicateAckPromise = tabB.getState().acknowledgeSyncBatch(batchS1);
      tabCBeginPromise = tabC.getState().beginSyncBatch();
    }
  };

  let ackA;
  let ackB;
  let batchC;
  try {
    ackA = await tabA.getState().acknowledgeSyncBatch(batchS1);
    assert.ok(tabBDuplicateAckPromise);
    assert.ok(tabCBeginPromise);
    [ackB, batchC] = await Promise.all([tabBDuplicateAckPromise, tabCBeginPromise]);
  } finally {
    window.Storage.prototype.setItem = origSetItem;
  }

  assert.equal(sawIntermediateUnackedState, true);
  assert.deepEqual(ackA, { applied: true, remaining: [{ variantId: 100, quantity: 2 }] });
  assert.deepEqual(ackB, { applied: false, remaining: [{ variantId: 100, quantity: 2 }] });
  assert.ok(batchC);
  assert.notEqual(batchC.syncId, batchS1.syncId);
  assert.deepEqual(batchC.entries, [{ variantId: 100, quantity: 2 }]);
  assert.deepEqual(guestStoreMod.readStoredGuestEntries(), [{ variantId: 100, quantity: 2 }]);
  assert.deepEqual(guestStoreMod.readStoredPendingSyncBatch(), batchC);
  assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_SYNC_LOCK_KEY), null);
});

test('Web Locks API serializes concurrent beginSyncBatch and mid-ack cross-tab interleaving under one lock', async () => {
  const tabA = guestStoreMod.createGuestCartStore();
  const tabB = guestStoreMod.createGuestCartStore();
  const tabC = guestStoreMod.createGuestCartStore();

  const lockQueues = new Map();
  const requestedLockNames = [];
  const mockLocks = {
    request(name, callback) {
      requestedLockNames.push(name);
      const prev = lockQueues.get(name) ?? Promise.resolve();
      let release;
      const current = new Promise((resolve) => {
        release = resolve;
      });
      lockQueues.set(name, prev.then(() => current));
      return prev.then(async () => {
        try {
          return await callback();
        } finally {
          release();
        }
      });
    },
  };

  const originalLocksDescriptor = Object.getOwnPropertyDescriptor(window.navigator, 'locks');
  Object.defineProperty(window.navigator, 'locks', {
    configurable: true,
    value: mockLocks,
  });

  const origRemoveItem = window.Storage.prototype.removeItem;
  try {
    await tabA.getState().replaceEntries([{ variantId: 100, quantity: 2 }]);
    tabB.getState().syncFromStorage();
    tabC.getState().syncFromStorage();

    // Concurrent beginSyncBatch across Tab A and Tab B must share the exact same syncId.
    const [batchA, batchB] = await Promise.all([
      tabA.getState().beginSyncBatch(),
      tabB.getState().beginSyncBatch(),
    ]);
    assert.ok(batchA);
    assert.ok(batchB);
    assert.equal(batchA.syncId, batchB.syncId);
    assert.deepEqual(batchA.entries, [{ variantId: 100, quantity: 2 }]);

    // Tab C calling beginSyncBatch between Tab A's acknowledgeSyncBatch writes must wait on navigator.locks.
    let tabCPromise = null;
    window.Storage.prototype.removeItem = function patchedRemoveItem(key) {
      origRemoveItem.call(this, key);
      if (key === guestStoreMod.GUEST_CART_STORAGE_KEY && !tabCPromise) {
        tabCPromise = tabC.getState().beginSyncBatch();
      }
    };

    const ackA = await tabA.getState().acknowledgeSyncBatch(batchA);
    assert.ok(tabCPromise);
    const batchC = await tabCPromise;

    assert.deepEqual(ackA, { applied: true, remaining: [] });
    assert.equal(batchC, null);
    assert.ok(requestedLockNames.length >= 4);
    assert.ok(requestedLockNames.every((name) => name === guestStoreMod.GUEST_CART_SYNC_LOCK_KEY));
  } finally {
    window.Storage.prototype.removeItem = origRemoveItem;
    if (originalLocksDescriptor) {
      Object.defineProperty(window.navigator, 'locks', originalLocksDescriptor);
    } else {
      delete window.navigator.locks;
    }
  }
});

test('stale localStorage cross-tab sync lock from a crashed tab is recovered automatically', async () => {
  const tabA = guestStoreMod.createGuestCartStore();
  await tabA.getState().replaceEntries([{ variantId: 100, quantity: 2 }]);
  window.localStorage.setItem(
    guestStoreMod.GUEST_CART_SYNC_LOCK_KEY,
    JSON.stringify({ owner: 'crashed-tab', expiresAt: Date.now() - 1000 }),
  );
  window.localStorage.setItem(
    `${guestStoreMod.GUEST_CART_SYNC_LOCK_REQ_PREFIX}crashed-tab`,
    JSON.stringify({ owner: 'crashed-tab', expiresAt: Date.now() - 1000 }),
  );

  const batch = await tabA.getState().beginSyncBatch();
  assert.ok(batch);
  assert.deepEqual(batch.entries, [{ variantId: 100, quantity: 2 }]);
  assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_SYNC_LOCK_KEY), null);
  assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_SYNC_LOCK_TURN_KEY), null);
});

test('tab B calling addEntry after tab A reads guest cart during acknowledgeSyncBatch waits on shared lock and preserves new SKU', async () => {
  const tabA = guestStoreMod.createGuestCartStore();
  const tabB = guestStoreMod.createGuestCartStore();

  await tabA.getState().replaceEntries([{ variantId: 100, quantity: 2 }]);
  tabB.getState().syncFromStorage();
  const batchS1 = await tabA.getState().beginSyncBatch();
  assert.ok(batchS1);

  const events = [];
  let tabBAddPromise = null;

  const origGetItem = window.Storage.prototype.getItem;
  const origRemoveItem = window.Storage.prototype.removeItem;
  window.Storage.prototype.getItem = function patchedGetItem(key) {
    const val = origGetItem.call(this, key);
    // Trigger Tab B's addEntry immediately after Tab A reads guest cart entries inside acknowledgeSyncBatch
    // and BEFORE Tab A writes the remaining entries.
    if (key === guestStoreMod.GUEST_CART_STORAGE_KEY && !tabBAddPromise) {
      events.push('tabA:read-entries');
      events.push('tabB:add-called');
      tabBAddPromise = tabB.getState().addEntry(202, 1, 5).then((res) => {
        events.push('tabB:add-done');
        return res;
      });
    }
    return val;
  };
  window.Storage.prototype.removeItem = function patchedRemoveItem(key) {
    origRemoveItem.call(this, key);
    if (key === guestStoreMod.GUEST_CART_STORAGE_KEY) {
      events.push('tabA:entries-written');
    }
  };

  let ackA;
  let addB;
  try {
    ackA = await tabA.getState().acknowledgeSyncBatch(batchS1).then((res) => {
      events.push('tabA:ack-done');
      return res;
    });
    assert.ok(tabBAddPromise, 'Expected tab B to invoke addEntry between tab A read and write');
    addB = await tabBAddPromise;
  } finally {
    window.Storage.prototype.getItem = origGetItem;
    window.Storage.prototype.removeItem = origRemoveItem;
  }

  assert.deepEqual(ackA, { applied: true, remaining: [] });
  assert.deepEqual(addB, { ok: true });
  assert.ok(events.indexOf('tabA:read-entries') < events.indexOf('tabB:add-called'));
  assert.ok(events.indexOf('tabB:add-called') < events.indexOf('tabA:entries-written'));
  assert.ok(events.indexOf('tabA:ack-done') < events.indexOf('tabB:add-done'));
  assert.deepEqual(guestStoreMod.readStoredGuestEntries(), [{ variantId: 202, quantity: 1 }]);
  assert.deepEqual(tabB.getState().entries, [{ variantId: 202, quantity: 1 }]);

  // Also verify addEntry re-reads localStorage under lock so a tab with stale in-memory state
  // cannot exceed stock when another tab already added units of the same SKU.
  const tabC = guestStoreMod.createGuestCartStore();
  assert.deepEqual(await tabA.getState().addEntry(300, 2, 3), { ok: true });
  // tabC's in-memory entries have NOT received a storage event yet (still stale).
  const blocked = await tabC.getState().addEntry(300, 2, 3);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'CART_EXCEEDS_STOCK');
  assert.equal(blocked.currentInCart, 2);
  assert.deepEqual(
    guestStoreMod.readStoredGuestEntries(),
    [{ variantId: 202, quantity: 1 }, { variantId: 300, quantity: 2 }],
  );
});

test('Lamport localStorage lock enforces mutual exclusion when two tabs acquire from empty lock state simultaneously', async () => {
  const listRemainingLockKeys = () => {
    const keys = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (
        k === guestStoreMod.GUEST_CART_SYNC_LOCK_KEY ||
        k === guestStoreMod.GUEST_CART_SYNC_LOCK_TURN_KEY ||
        (k && k.startsWith(guestStoreMod.GUEST_CART_SYNC_LOCK_REQ_PREFIX))
      ) {
        keys.push(k);
      }
    }
    return keys;
  };

  assert.deepEqual(listRemainingLockKeys(), []);

  let activeInCS = 0;
  let maxActiveInCS = 0;
  const events = [];
  let releaseTabA;
  const tabABarrier = new Promise((resolve) => { releaseTabA = resolve; });
  let tabAPromise = null;
  let tabCPromise = null;

  const origGetItem = window.Storage.prototype.getItem;
  let emptyLockReadCount = 0;
  window.Storage.prototype.getItem = function patchedGetItem(key) {
    const val = origGetItem.call(this, key);
    if (key === guestStoreMod.GUEST_CART_SYNC_LOCK_KEY && val === null) {
      emptyLockReadCount += 1;
      if (emptyLockReadCount === 1) {
        // Tab B just observed Y === null from an empty lock state.
        // Before Tab B writes Y := B, Tab C ALSO reads Y === null and Tab A acquires & holds CS!
        tabCPromise = guestStoreMod.withGuestCartLock(async () => {
          activeInCS += 1;
          maxActiveInCS = Math.max(maxActiveInCS, activeInCS);
          events.push('C:enter');
          await new Promise((resolve) => setTimeout(resolve, 10));
          events.push('C:exit');
          activeInCS -= 1;
          return 'C';
        });
      } else if (emptyLockReadCount === 2) {
        // Tab C also observed Y === null. Now Tab A reads Y === null, confirms X === A, and enters CS!
        tabAPromise = guestStoreMod.withGuestCartLock(async () => {
          activeInCS += 1;
          maxActiveInCS = Math.max(maxActiveInCS, activeInCS);
          events.push('A:enter');
          await tabABarrier;
          events.push('A:exit');
          activeInCS -= 1;
          return 'A';
        });
      }
    }
    return val;
  };

  let tabBPromise;
  try {
    tabBPromise = guestStoreMod.withGuestCartLock(async () => {
      activeInCS += 1;
      maxActiveInCS = Math.max(maxActiveInCS, activeInCS);
      events.push('B:enter');
      await new Promise((resolve) => setTimeout(resolve, 10));
      events.push('B:exit');
      activeInCS -= 1;
      return 'B';
    });

    assert.equal(emptyLockReadCount, 3, 'Expected all three tabs (B, C, A) to observe empty lock state');
    assert.ok(tabAPromise);
    assert.ok(tabCPromise);
    // Give Tab B and Tab C time to attempt overwriting Y using their stale empty reads while Tab A holds CS.
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(activeInCS, 1);
    assert.equal(maxActiveInCS, 1);
    assert.deepEqual(events, ['A:enter']);

    // Release Tab A; Tab B and Tab C must now enter strictly one at a time.
    releaseTabA();
    const results = await Promise.all([tabAPromise, tabBPromise, tabCPromise]);
    assert.deepEqual(results, ['A', 'B', 'C']);
  } finally {
    window.Storage.prototype.getItem = origGetItem;
  }

  assert.equal(activeInCS, 0);
  assert.equal(maxActiveInCS, 1);
  assert.equal(events.length, 6);
  // Every enter must be immediately paired with its own exit (zero overlap).
  assert.equal(events[0], 'A:enter');
  assert.equal(events[1], 'A:exit');
  assert.equal(events[2].split(':')[1], 'enter');
  assert.equal(events[3], `${events[2].split(':')[0]}:exit`);
  assert.equal(events[4].split(':')[1], 'enter');
  assert.equal(events[5], `${events[4].split(':')[0]}:exit`);
  assert.deepEqual(listRemainingLockKeys(), []);
});

const blockStorageWrites = (shouldBlock) => {
  const origSetItem = window.Storage.prototype.setItem;
  window.Storage.prototype.setItem = function blockedSetItem(key, value) {
    if (shouldBlock(key)) {
      throw new window.DOMException('The quota has been exceeded.', 'QuotaExceededError');
    }
    return origSetItem.call(this, key, value);
  };
  return () => {
    window.Storage.prototype.setItem = origSetItem;
  };
};

test('guest addEntry reports localStorage write failures and never drops a previously added SKU', async () => {
  const store = guestStoreMod.createGuestCartStore();
  assert.deepEqual(await store.getState().addEntry(100, 1, 5), { ok: true });
  const storedBefore = window.localStorage.getItem(guestStoreMod.GUEST_CART_STORAGE_KEY);

  const restore = blockStorageWrites((key) => key === guestStoreMod.GUEST_CART_STORAGE_KEY);
  try {
    const first = await store.getState().addEntry(200, 1, 5);
    const second = await store.getState().addEntry(300, 1, 5);
    for (const result of [first, second]) {
      assert.equal(result.ok, false);
      assert.equal(result.code, 'CART_STORAGE_WRITE_FAILED');
      assert.match(result.message, /Không thể lưu giỏ hàng/);
    }
    // In-memory state never runs ahead of storage, so nothing "succeeds" and later disappears.
    assert.deepEqual(store.getState().entries, [{ variantId: 100, quantity: 1 }]);
    assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_STORAGE_KEY), storedBefore);
  } finally {
    restore();
  }

  assert.deepEqual(await store.getState().addEntry(200, 1, 5), { ok: true });
  assert.deepEqual(await store.getState().addEntry(300, 1, 5), { ok: true });
  assert.deepEqual(
    store.getState().entries.map((e) => e.variantId),
    [100, 200, 300],
  );
  assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_SYNC_LOCK_KEY), null);
});

test('acknowledgeSyncBatch rolls back every key when a storage write fails so the retry reuses the same syncId', async () => {
  const tab = guestStoreMod.createGuestCartStore();
  await tab.getState().replaceEntries([{ variantId: 100, quantity: 2 }, { variantId: 200, quantity: 1 }]);
  const batch = await tab.getState().beginSyncBatch();
  assert.ok(batch);
  const entriesBefore = window.localStorage.getItem(guestStoreMod.GUEST_CART_STORAGE_KEY);
  const batchBefore = window.localStorage.getItem(guestStoreMod.GUEST_CART_SYNC_BATCH_KEY);

  const restore = blockStorageWrites((key) => key === guestStoreMod.GUEST_CART_ACKED_SYNC_IDS_KEY);
  try {
    await assert.rejects(
      tab.getState().acknowledgeSyncBatch(batch),
      (err) => err.name === 'GuestCartStorageError' && err.code === 'CART_STORAGE_WRITE_FAILED',
    );
  } finally {
    restore();
  }

  // Entries were already removed before the acked-ids write failed: they must be restored.
  assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_STORAGE_KEY), entriesBefore);
  assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_SYNC_BATCH_KEY), batchBefore);
  assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_ACKED_SYNC_IDS_KEY), null);
  assert.deepEqual(tab.getState().entries, batch.entries);

  // runGuestCartSync marks the sync as failed; the retry must resend the very same syncId.
  tab.getState().markSyncFailed({ code: null, message: 'storage', availableStock: null });
  const retry = await tab.getState().beginSyncBatch();
  assert.ok(retry);
  assert.equal(retry.syncId, batch.syncId);
  const ack = await tab.getState().acknowledgeSyncBatch(retry);
  assert.equal(ack.applied, true);
  assert.deepEqual(ack.remaining, []);
});

test('beginSyncBatch never returns a batch whose syncId could not be persisted', async () => {
  const tab = guestStoreMod.createGuestCartStore();
  await tab.getState().replaceEntries([{ variantId: 100, quantity: 2 }]);

  const restore = blockStorageWrites((key) => key === guestStoreMod.GUEST_CART_SYNC_BATCH_KEY);
  try {
    await assert.rejects(
      tab.getState().beginSyncBatch(),
      (err) => err.name === 'GuestCartStorageError' && err.code === 'CART_STORAGE_WRITE_FAILED',
    );
  } finally {
    restore();
  }
  assert.equal(tab.getState().syncing, false);
  assert.equal(tab.getState().pendingSyncBatch, null);
  assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_SYNC_BATCH_KEY), null);
  assert.deepEqual(tab.getState().entries, [{ variantId: 100, quantity: 2 }]);
});

test('fallback lock lease is renewed while a long task runs, so another tab cannot enter after the TTL', async () => {
  const realWait = (ms) => new Promise((resolve) => {
    // Real timers keep running: only setInterval (heartbeat) and Date are mocked.
    setTimeout(resolve, ms);
  });
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() });
  const events = [];
  let releaseA;
  const barrierA = new Promise((resolve) => { releaseA = resolve; });
  try {
    const tabA = guestStoreMod.withGuestCartLock(async (guard) => {
      events.push('A:enter');
      await barrierA;
      guard.assertHeld();
      events.push('A:exit');
    });
    await realWait(20);
    assert.deepEqual(events, ['A:enter']);

    const tabB = guestStoreMod.withGuestCartLock(() => {
      events.push('B:enter');
    });
    // Advance 6s (> 5s TTL, < 10s max wait) in 1s steps; each step fires the heartbeat.
    for (let i = 0; i < 6; i += 1) {
      mock.timers.tick(1_000);
      await realWait(15);
    }
    assert.deepEqual(events, ['A:enter'], 'tab B must keep waiting while tab A is alive');

    releaseA();
    await tabA;
    await tabB;
    assert.deepEqual(events, ['A:enter', 'A:exit', 'B:enter']);
  } finally {
    releaseA?.();
    mock.timers.reset();
  }
  assert.equal(window.localStorage.getItem(guestStoreMod.GUEST_CART_SYNC_LOCK_KEY), null);
});

test('a frozen tab whose fallback lease expired cannot write after another tab took over the lock', async () => {
  const tabB = guestStoreMod.createGuestCartStore();
  await tabB.getState().replaceEntries([{ variantId: 100, quantity: 1 }]);

  let resumeA;
  const frozen = new Promise((resolve) => { resumeA = resolve; });
  let staleSnapshot = null;
  const tabA = guestStoreMod.withGuestCartLock(async (guard) => {
    staleSnapshot = guestStoreMod.readStoredGuestEntries();
    await frozen; // Tab A is frozen by the browser past the lease TTL.
    guard.assertHeld();
    window.localStorage.setItem(
      guestStoreMod.GUEST_CART_STORAGE_KEY,
      JSON.stringify([...staleSnapshot, { variantId: 999, quantity: 1 }]),
    );
    return 'A wrote';
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(staleSnapshot, [{ variantId: 100, quantity: 1 }]);

  const realNow = Date.now;
  Date.now = () => realNow() + 6_000;
  try {
    // Tab B takes over the expired lock and adds a new SKU.
    assert.deepEqual(await tabB.getState().addEntry(200, 1, 5), { ok: true });
    resumeA();
    await assert.rejects(tabA, (err) => err.name === 'GuestCartLockLostError' && err.code === 'CART_LOCK_LOST');
  } finally {
    Date.now = realNow;
    resumeA();
  }
  assert.deepEqual(guestStoreMod.readStoredGuestEntries(), [
    { variantId: 100, quantity: 1 },
    { variantId: 200, quantity: 1 },
  ]);
});

test('signed-in Customer can apply a voucher on Cart and changing quantity clears the stale voucher quote', async () => {
  let qty = 2;
  const makeCart = () => {
    const item = sampleItem({
      quantity: qty,
      lineListTotal: 10990000 * qty,
      lineDiscount: 1100000 * qty,
      lineSubtotal: 9890000 * qty,
    });
    return {
      cartId: 1,
      items: [item],
      totalItems: qty,
      originalSubtotal: item.lineListTotal,
      productDiscount: item.lineDiscount,
      subtotalAmount: item.lineSubtotal,
      hasUnavailableItems: false,
      warnings: [],
    };
  };

  api.defaults.adapter = async (config) => {
    requests.push(config);
    if (config.method === 'get' && config.url === '/cart') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: makeCart() } };
    }
    if (config.method === 'post' && config.url === '/cart/apply-voucher') {
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: {
          success: true,
          data: {
            voucher: { id: 5, code: 'SOOPI10', name: 'Giảm 10%', discountType: 'PERCENT', discountValue: 10, maxDiscountAmount: 1000000 },
            subtotalAmount: 19780000,
            voucherDiscount: 1000000,
            shippingFee: 30000,
            finalTotal: 18810000,
          },
        },
      };
    }
    if (config.method === 'patch' && config.url === '/cart/items/11') {
      qty = JSON.parse(config.data).quantity;
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: makeCart() } };
    }
    throw new Error(`Unexpected request: ${config.method} ${config.url}`);
  };

  const auth = {
    isConfigured: false,
    isLoaded: true,
    isSignedIn: true,
    isAdmin: false,
    isStaff: false,
    isStaffOrAdmin: false,
    role: 'CUSTOMER',
    currentUserId: 7,
    profileError: null,
    retryProfile: () => {},
    isRetryingProfile: false,
    getToken: token,
  };

  await act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, { value: auth },
          h(MemoryRouter, { initialEntries: ['/cart'] },
            h(Routes, null, h(Route, { path: '/cart', element: h(Cart) })),
          ),
        ),
      ),
    );
  });
  await settle();

  const voucherInput = document.querySelector('input[placeholder*="SOOPI10"]');
  assert.ok(voucherInput, 'Expected VoucherApplyBox input for signed-in customer');
  const nativeSetter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    nativeSetter.call(voucherInput, 'SOOPI10');
    voucherInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });

  const applyBtn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) => b.textContent.includes('Áp dụng'));
  assert.ok(applyBtn, 'Expected apply voucher button');
  await act(async () => { applyBtn.click(); });
  await settle();

  assert.match(document.body.textContent, /Giảm giá voucher \(SOOPI10\)/);
  assert.match(document.body.textContent, /18\.810\.000/);

  // Changing quantity alters cartSignature and automatically clears the stale voucher quote
  const incBtn = document.querySelector('button[aria-label="Tăng số lượng AMD Ryzen 7 7800X3D"]');
  assert.ok(incBtn, 'Expected increase quantity button');
  await act(async () => { incBtn.click(); });
  await settle();

  assert.doesNotMatch(document.body.textContent, /Giảm giá voucher \(SOOPI10\)/);
});
