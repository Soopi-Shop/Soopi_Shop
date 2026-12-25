import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { JSDOM } from 'jsdom';

/**
 * N1-48 System Test (Frontend API Contract + Responsive Shell + Chunk Error Recovery):
 * Verifies the connected storefront journey (Search -> Detail -> Cart -> Checkout -> Orders -> Review),
 * responsive mobile/tablet/desktop shell contracts (MainLayout compact sticky header, AdminLayout mobile drawer),
 * and RouteErrorBoundary fallback when a lazy-loaded route chunk fails.
 */
let server, api, AuthContext, MainLayout, AdminLayout, RouteErrorBoundary;
let searchLib, cartLib, checkoutLib, orderLib, reviewLib;
let requests;

const CUSTOMER_AUTH = {
  isConfigured: false,
  isLoaded: true,
  isSignedIn: true,
  role: 'CUSTOMER',
  isAdmin: false,
  isStaff: false,
  isStaffOrAdmin: false,
  profile: {
    id: 10,
    clerkUserId: 'clerk_e2e_customer',
    fullName: 'Nguyen E2E',
    email: 'e2e@soopi.vn',
    phone: '0901234567',
    role: 'CUSTOMER',
    status: 'ACTIVE',
  },
  profileStatus: 'ready',
  profileError: null,
  retryProfile: () => {},
  getToken: async () => 'e2e-customer-jwt',
};

const STAFF_AUTH = {
  ...CUSTOMER_AUTH,
  role: 'STAFF',
  isStaff: true,
  isStaffOrAdmin: true,
  profile: { ...CUSTOMER_AUTH.profile, role: 'STAFF' },
  getToken: async () => 'e2e-staff-jwt',
};

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
  ({ MainLayout } = await server.ssrLoadModule('/src/layouts/MainLayout.tsx'));
  ({ AdminLayout } = await server.ssrLoadModule('/src/layouts/AdminLayout.tsx'));
  ({ RouteErrorBoundary } = await server.ssrLoadModule('/src/components/RouteErrorBoundary.tsx'));
  searchLib = await server.ssrLoadModule('/src/lib/productSearch.ts');
  cartLib = await server.ssrLoadModule('/src/lib/cart.ts');
  checkoutLib = await server.ssrLoadModule('/src/lib/checkout.ts');
  orderLib = await server.ssrLoadModule('/src/lib/orders.ts');
  reviewLib = await server.ssrLoadModule('/src/lib/reviews.ts');
});

after(async () => {
  await server?.close();
});

beforeEach(() => {
  requests = [];
});

test('E2E purchase flow API chain: Search -> Detail -> Cart -> Checkout -> Order -> Review', async () => {
  const getToken = CUSTOMER_AUTH.getToken;
  api.defaults.adapter = async (config) => {
    requests.push({
      method: config.method?.toUpperCase(),
      url: config.url,
      params: config.params,
      auth: config.headers?.get?.('Authorization') ?? config.headers?.Authorization ?? null,
      idempotencyKey: config.headers?.get?.('Idempotency-Key') ?? config.headers?.['Idempotency-Key'] ?? null,
    });
    if (config.url === '/products') {
      return {
        config, status: 200, statusText: 'OK', headers: {},
        data: {
          success: true,
          data: { items: [{ id: 101, name: 'AMD Ryzen 7 7800X3D', slug: 'amd-ryzen-7-7800x3d', minSalePrice: 9500000, inStock: true }] },
          meta: { page: 0, size: 20, totalElements: 1, totalPages: 1, sort: 'createdAt,desc' },
        },
      };
    }
    if (config.url === '/products/amd-ryzen-7-7800x3d') {
      return {
        config, status: 200, statusText: 'OK', headers: {},
        data: {
          success: true,
          data: {
            id: 101,
            name: 'AMD Ryzen 7 7800X3D',
            slug: 'amd-ryzen-7-7800x3d',
            variants: [{ id: 501, sku: 'AMD-7800X3D-BOX', salePrice: 9500000, stockQuantity: 10 }],
          },
        },
      };
    }
    if (config.url === '/cart/items') {
      return {
        config, status: 200, statusText: 'OK', headers: {},
        data: {
          success: true,
          data: { cartId: 1, items: [{ cartItemId: 11, variantId: 501, quantity: 2 }], subtotalAmount: 19000000, totalItems: 2, warnings: [] },
        },
      };
    }
    if (config.url === '/checkout/preview') {
      return {
        config, status: 200, statusText: 'OK', headers: {},
        data: { success: true, data: { subtotal: 19000000, voucherDiscount: 1000000, shippingFee: 0, finalTotal: 18000000 } },
      };
    }
    if (config.url === '/checkout/orders') {
      return {
        config, status: 200, statusText: 'OK', headers: {},
        data: {
          success: true,
          data: {
            order: { id: 901, orderCode: 'SOOPI-E2E-901', status: 'PENDING', paymentStatus: 'UNPAID', finalTotal: 18000000 },
            paymentAttempt: null,
          },
        },
      };
    }
    if (config.url === '/orders/901') {
      return {
        config, status: 200, statusText: 'OK', headers: {},
        data: {
          success: true,
          data: { id: 901, orderCode: 'SOOPI-E2E-901', status: 'COMPLETED', paymentStatus: 'PAID', finalTotal: 18000000, items: [] },
        },
      };
    }
    if (config.url === '/products/101/reviews/eligibility') {
      return {
        config, status: 200, statusText: 'OK', headers: {},
        data: { success: true, data: { canReview: true, reason: null, eligibleOrders: [{ orderId: 901, orderCode: 'SOOPI-E2E-901' }] } },
      };
    }
    if (config.url === '/products/101/reviews') {
      return {
        config, status: 201, statusText: 'Created', headers: {},
        data: { success: true, data: { id: 701, rating: 5, comment: 'Chay rat mat', isVerifiedPurchase: true } },
      };
    }
    return { config, status: 404, statusText: 'Not Found', headers: {}, data: { success: false } };
  };

  // 1. Search
  const page = await searchLib.searchProducts({ ...searchLib.EMPTY_FILTERS, keyword: '7800X3D', inStock: true });
  assert.equal(page.items.length, 1);

  // 2. Detail
  const detail = await searchLib.fetchProductDetail(page.items[0].slug);
  assert.equal(detail.variants[0].id, 501);

  // 3. Cart
  const cart = await cartLib.addCartItem(getToken, 501, 2);
  assert.equal(cart.totalItems, 2);

  // 4. Checkout preview + place order
  const preview = await checkoutLib.previewCheckout(getToken, 'E2E10');
  assert.equal(preview.finalTotal, 18000000);
  const placed = await checkoutLib.createCheckoutOrder(
    getToken,
    { addressId: 1, paymentMethod: 'COD', voucherCode: 'E2E10' },
    'e2e-fe-key-1',
  );
  assert.equal(placed.order.id, 901);

  // 5. Order status check (after fulfillment -> COMPLETED)
  const order = await orderLib.fetchCustomerOrderDetail(getToken, placed.order.id);
  assert.equal(order.status, 'COMPLETED');

  // 6. Verified Review
  const elig = await reviewLib.fetchReviewEligibility(getToken, 101);
  assert.equal(elig.canReview, true);
  const review = await reviewLib.createProductReview(getToken, 101, { orderId: 901, rating: 5, comment: 'Chay rat mat' });
  assert.equal(review.isVerifiedPurchase, true);

  assert.deepEqual(
    requests.map((r) => `${r.method} ${r.url}`),
    [
      'GET /products',
      'GET /products/amd-ryzen-7-7800x3d',
      'POST /cart/items',
      'POST /checkout/preview',
      'POST /checkout/orders',
      'GET /orders/901',
      'GET /products/101/reviews/eligibility',
      'POST /products/101/reviews',
    ],
  );
  // Public storefront reads must not require auth; all customer-scoped mutations/reads must carry Bearer JWT
  assert.equal(requests[0].auth, null);
  assert.equal(requests[1].auth, null);
  for (const r of requests.slice(2)) {
    assert.equal(r.auth, 'Bearer e2e-customer-jwt', `Missing Bearer token on ${r.method} ${r.url}`);
  }
  assert.equal(requests[4].idempotencyKey, 'e2e-fe-key-1');
});

test('MainLayout exposes both desktop and mobile search forms and responsive navigation landmarks', () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const html = renderToString(
    h(
      QueryClientProvider,
      { client: queryClient },
      h(
        AuthContext.Provider,
        { value: CUSTOMER_AUTH },
        h(
          MemoryRouter,
          { initialEntries: ['/'] },
          h(Routes, null, h(Route, { path: '/', element: h(MainLayout) })),
        ),
      ),
    ),
  );

  assert.match(html, /id="header-product-search"/);
  assert.match(html, /id="mobile-header-product-search"/);
  assert.match(html, /aria-label="Tìm kiếm linh kiện trên di động"/);
  assert.match(html, /aria-label="Main navigation"/);
  assert.match(html, /Giỏ hàng/);
  assert.match(html, /Đơn hàng của tôi/);
});

test('AdminLayout renders mobile menu toggle with aria-controls and hides admin-only links for STAFF', () => {
  const html = renderToString(
    h(
      AuthContext.Provider,
      { value: STAFF_AUTH },
      h(
        MemoryRouter,
        { initialEntries: ['/admin/dashboard'] },
        h(Routes, null, h(Route, { path: '/admin/*', element: h(AdminLayout) })),
      ),
    ),
  );

  assert.match(html, /aria-controls="admin-sidebar"/);
  assert.match(html, /aria-label="Toggle navigation menu"/);
  assert.match(html, /Staff Panel/);
  assert.match(html, /Kho hàng/);
  assert.doesNotMatch(html, /Tài khoản/);
  assert.doesNotMatch(html, /Voucher/);
});

test('RouteErrorBoundary catches failed lazy chunk renders and exposes reload recovery without losing layout', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/checkout',
  });
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevConsoleError = console.error;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  console.error = () => {};

  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(dom.window.document.getElementById('root'));

  let reloadCount = 0;
  function BrokenChunkPage() {
    throw new Error('Failed to fetch dynamically imported module: /assets/Checkout-stale.js');
  }

  try {
    await act(async () => {
      root.render(
        h(
          MemoryRouter,
          { initialEntries: ['/checkout'] },
          h(
            'div',
            null,
            h('header', { 'data-testid': 'shell-header' }, 'SOOPI'),
            h(
              RouteErrorBoundary,
              { resetKey: '/checkout', onReload: () => { reloadCount += 1; } },
              h(BrokenChunkPage),
            ),
          ),
        ),
      );
    });

    const container = dom.window.document.getElementById('root');
    assert.match(container.textContent, /SOOPI/);
    assert.match(container.textContent, /Không thể tải nội dung trang/);
    const reloadBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent.includes('Tải lại trang'));
    assert.ok(reloadBtn, 'Expected reload recovery button');

    await act(async () => {
      reloadBtn.click();
    });
    assert.equal(reloadCount, 1);

    // Navigating to a different route (resetKey changes) recovers without full page reload.
    await act(async () => {
      root.render(
        h(
          MemoryRouter,
          { initialEntries: ['/orders'] },
          h(
            'div',
            null,
            h('header', { 'data-testid': 'shell-header' }, 'SOOPI'),
            h(
              RouteErrorBoundary,
              { resetKey: '/orders', onReload: () => { reloadCount += 1; } },
              h('main', null, 'Đơn hàng của tôi'),
            ),
          ),
        ),
      );
    });
    assert.match(container.textContent, /Đơn hàng của tôi/);
    assert.doesNotMatch(container.textContent, /Không thể tải nội dung trang/);
  } finally {
    await act(async () => {
      root.unmount();
    });
    console.error = prevConsoleError;
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    dom.window.close();
  }
});

test('RouteErrorBoundary preserves mounted layout and child state across route transitions when healthy', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/admin/products/new',
  });
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  const { act, useEffect, useState } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(dom.window.document.getElementById('root'));

  let mountCount = 0;
  function StatefulEditor() {
    const [saved, setSaved] = useState(false);
    useEffect(() => {
      mountCount += 1;
    }, []);
    return h(
      'div',
      null,
      h('button', { type: 'button', onClick: () => setSaved(true) }, 'Lưu'),
      saved ? h('p', { role: 'status' }, 'Đã lưu sản phẩm.') : null,
    );
  }

  try {
    await act(async () => {
      root.render(
        h(
          MemoryRouter,
          { initialEntries: ['/admin/products/new'] },
          h(RouteErrorBoundary, { resetKey: '/admin/products/new' }, h(StatefulEditor)),
        ),
      );
    });

    const container = dom.window.document.getElementById('root');
    const saveBtn = container.querySelector('button');
    await act(async () => {
      saveBtn.click();
    });
    assert.match(container.textContent, /Đã lưu sản phẩm\./);
    assert.equal(mountCount, 1);

    // Simulate navigating from /admin/products/new -> /admin/products/7 (resetKey changes while healthy).
    await act(async () => {
      root.render(
        h(
          MemoryRouter,
          { initialEntries: ['/admin/products/7'] },
          h(RouteErrorBoundary, { resetKey: '/admin/products/7' }, h(StatefulEditor)),
        ),
      );
    });

    assert.equal(mountCount, 1, 'RouteErrorBoundary must not unmount healthy children when resetKey changes');
    assert.match(container.textContent, /Đã lưu sản phẩm\./, 'Child state must be preserved across route transition');
  } finally {
    await act(async () => {
      root.unmount();
    });
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    dom.window.close();
  }
});
