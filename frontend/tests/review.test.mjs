import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let dom, server, createRoot, root, client, AuthContext, RequireAdmin, AdminLayout, AdminReviews, ProductDetail, api, requests;

// Wait for queries and mutations to finish instead of a fixed delay, which failed on a busy machine.
const settle = async () => {
  const deadline = Date.now() + 5000;
  do {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 35)); });
  } while ((client.isFetching() || client.isMutating()) && Date.now() < deadline);
};

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/products/ryzen-7800x3d' });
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
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
  ({ RequireAdmin } = await server.ssrLoadModule('/src/components/RequireAdmin.tsx'));
  ({ AdminLayout } = await server.ssrLoadModule('/src/layouts/AdminLayout.tsx'));
  ({ AdminReviews } = await server.ssrLoadModule('/src/pages/AdminReviews.tsx'));
  ({ ProductDetail } = await server.ssrLoadModule('/src/pages/ProductDetail.tsx'));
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
});

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  client?.clear();
});

const authValue = (overrides = {}) => ({
  isConfigured: false,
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
  getToken: async () => 'jwt-token',
  ...overrides,
});

const sampleProduct = {
  id: 10,
  name: 'AMD Ryzen 7 7800X3D',
  slug: 'ryzen-7800x3d',
  description: 'CPU Gaming 8 nhân 16 luồng',
  warrantyMonths: 36,
  conditionType: 'NEW_FULLBOX',
  status: 'ACTIVE',
  avgRating: 5,
  reviewCount: 1,
  categoryId: 1,
  categoryName: 'CPU',
  brandId: 1,
  brandName: 'AMD',
  variants: [
    { id: 100, sku: 'AMD-7800X3D', variantName: 'Box', listPrice: 10990000, salePrice: 9890000, stockQuantity: 5, lowStockThreshold: 2, active: true },
  ],
  images: [],
  specifications: [],
};

const samplePublicReviews = {
  items: [
    {
      id: 1,
      reviewerName: 'Nguyễn Văn An',
      rating: 5,
      comment: 'Chạy mát và ổn định',
      verifiedPurchase: true,
      createdAt: '2026-12-10T10:00:00Z',
    },
  ],
};

const sampleAdminReview = (overrides = {}) => ({
  id: 1,
  productId: 10,
  productName: 'AMD Ryzen 7 7800X3D',
  productSlug: 'ryzen-7800x3d',
  productAvgRating: 5,
  productReviewCount: 1,
  orderId: 50,
  orderCode: 'SOOPI-2026-0001',
  userId: 3,
  reviewerName: 'Nguyễn Văn An',
  reviewerEmail: 'an@soopi.vn',
  rating: 5,
  comment: 'Chạy mát và ổn định',
  isVerifiedPurchase: true,
  isVisible: true,
  createdAt: '2026-12-10T10:00:00Z',
  updatedAt: '2026-12-10T10:00:00Z',
  ...overrides,
});

test('Guest sees login prompt and verified purchase badge on ProductDetail', async () => {
  api.defaults.adapter = async (config) => {
    requests.push(config);
    if (config.url === '/products/ryzen-7800x3d') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: sampleProduct } };
    }
    if (config.url === '/products/ryzen-7800x3d/reviews') {
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: { success: true, data: samplePublicReviews, meta: { page: 0, size: 5, totalElements: 1, totalPages: 1, sort: 'createdAt,desc' } },
      };
    }
    throw new Error(`Unexpected request: ${config.method} ${config.url}`);
  };

  await act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, { value: authValue() },
          h(MemoryRouter, { initialEntries: ['/products/ryzen-7800x3d'] },
            h(Routes, null, h(Route, { path: '/products/:idOrSlug', element: h(ProductDetail) })),
          ),
        ),
      ),
    );
  });
  await settle();

  const text = document.body.textContent;
  assert.match(text, /Vui lòng đăng nhập tài khoản khách hàng đã mua sản phẩm để gửi đánh giá/);
  assert.match(text, /Đã mua hàng tại Soopi Shop/);
  assert.equal(requests.some((r) => r.url.includes('/eligibility')), false);
});

test('Eligible Customer submits verified review on ProductDetail', async () => {
  let submittedPayload = null;
  let eligible = true;

  api.defaults.adapter = async (config) => {
    requests.push(config);
    if (config.url === '/products/ryzen-7800x3d') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: sampleProduct } };
    }
    if (config.url === '/products/ryzen-7800x3d/reviews') {
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: { success: true, data: samplePublicReviews, meta: { page: 0, size: 5, totalElements: 1, totalPages: 1, sort: 'createdAt,desc' } },
      };
    }
    if (config.url === '/products/10/reviews/eligibility') {
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: {
          success: true,
          data: eligible
            ? {
                productId: 10,
                canReview: true,
                alreadyReviewedAll: false,
                eligibleOrders: [{ orderId: 50, orderCode: 'SOOPI-2026-0001', orderedAt: '2026-12-09T10:00:00Z' }],
              }
            : { productId: 10, canReview: false, alreadyReviewedAll: true, eligibleOrders: [] },
        },
      };
    }
    if (config.method === 'post' && config.url === '/products/10/reviews') {
      submittedPayload = JSON.parse(config.data);
      eligible = false;
      return {
        config,
        status: 201,
        statusText: 'Created',
        headers: {},
        data: {
          success: true,
          data: {
            id: 2,
            productId: 10,
            orderId: 50,
            reviewerName: 'Khách hàng',
            rating: submittedPayload.rating,
            comment: submittedPayload.comment,
            isVerifiedPurchase: true,
            isVisible: true,
            productAvgRating: 4.5,
            productReviewCount: 2,
            createdAt: '2026-12-13T10:00:00Z',
            updatedAt: '2026-12-13T10:00:00Z',
          },
        },
      };
    }
    throw new Error(`Unexpected request: ${config.method} ${config.url}`);
  };

  await act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, { value: authValue({ isSignedIn: true, role: 'CUSTOMER', currentUserId: 3 }) },
          h(MemoryRouter, { initialEntries: ['/products/ryzen-7800x3d'] },
            h(Routes, null, h(Route, { path: '/products/:idOrSlug', element: h(ProductDetail) })),
          ),
        ),
      ),
    );
  });
  await settle();

  const fourStarBtn = document.querySelector('button[aria-label="4 sao"]');
  assert.ok(fourStarBtn, 'Expected 4-star button');
  await act(async () => { fourStarBtn.click(); });

  const textarea = document.querySelector('textarea');
  const nativeSetter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    nativeSetter.call(textarea, 'Đóng gói chắc chắn, chạy êm');
    textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });

  const submitBtn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) => b.textContent.includes('Gửi đánh giá'));
  assert.ok(submitBtn, 'Expected submit button');
  await act(async () => { submitBtn.click(); });
  await settle();

  assert.deepEqual(submittedPayload, { orderId: 50, rating: 4, comment: 'Đóng gói chắc chắn, chạy êm' });
  assert.match(document.body.textContent, /Bạn đã đánh giá sản phẩm này cho tất cả đơn hàng đã hoàn tất/);
});

test('AdminReviews lists reviews, filters, and toggles visibility; Staff is blocked by RequireAdmin', async () => {
  let visibleState = true;
  let patchPayload = null;

  api.defaults.adapter = async (config) => {
    requests.push(config);
    if (config.method === 'get' && config.url === '/admin/reviews') {
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: {
          success: true,
          data: { items: [sampleAdminReview({ isVisible: visibleState })] },
          meta: { page: 0, size: 20, totalElements: 1, totalPages: 1, sort: 'createdAt,desc' },
        },
      };
    }
    if (config.method === 'patch' && config.url === '/admin/reviews/1/visibility') {
      patchPayload = JSON.parse(config.data);
      visibleState = patchPayload.isVisible;
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: {
          success: true,
          data: sampleAdminReview({ isVisible: visibleState, productAvgRating: visibleState ? 5 : 0, productReviewCount: visibleState ? 1 : 0 }),
        },
      };
    }
    throw new Error(`Unexpected request: ${config.method} ${config.url}`);
  };

  // Staff cannot access /admin/reviews via RequireAdmin
  await act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, { value: authValue({ isSignedIn: true, role: 'STAFF', isStaff: true, isStaffOrAdmin: true, currentUserId: 2 }) },
          h(MemoryRouter, { initialEntries: ['/admin/reviews'] },
            h(Routes, null,
              h(Route, { path: '/admin/reviews', element: h(RequireAdmin, null, h(AdminReviews)) }),
            ),
          ),
        ),
      ),
    );
  });
  await settle();
  assert.equal(requests.length, 0);

  // Admin can access /admin/reviews and hide a review
  await act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, { value: authValue({ isSignedIn: true, role: 'ADMIN', isAdmin: true, isStaffOrAdmin: true, currentUserId: 1 }) },
          h(MemoryRouter, { initialEntries: ['/admin/reviews'] },
            h(Routes, null,
              h(Route, { path: '/admin', element: h(AdminLayout) },
                h(Route, { path: 'reviews', element: h(RequireAdmin, null, h(AdminReviews)) }),
              ),
            ),
          ),
        ),
      ),
    );
  });
  await settle();

  assert.match(document.body.textContent, /Kiểm duyệt đánh giá sản phẩm/);
  assert.match(document.body.textContent, /Đang hiển thị/);

  const hideBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('Ẩn đánh giá'));
  assert.ok(hideBtn, 'Expected hide button');
  await act(async () => { hideBtn.click(); });
  await settle();

  assert.deepEqual(patchPayload, { isVisible: false });
  assert.match(document.body.textContent, /Đã ẩn đánh giá #1/);
  assert.match(document.body.textContent, /Hiển thị lại/);
});

test('AdminReviews steps back from out-of-range page when filtered results shrink', async () => {
  let currentTotalPages = 2;
  api.defaults.adapter = async (config) => {
    requests.push(config);
    if (config.method === 'get' && config.url === '/admin/reviews') {
      const page = config.params?.page ?? 0;
      const items = page < currentTotalPages ? [sampleAdminReview({ id: page + 1 })] : [];
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: {
          success: true,
          data: { items },
          meta: { page, size: 20, totalElements: currentTotalPages, totalPages: currentTotalPages, sort: 'createdAt,desc' },
        },
      };
    }
    if (config.method === 'patch' && config.url === '/admin/reviews/2/visibility') {
      currentTotalPages = 1;
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: { success: true, data: sampleAdminReview({ id: 2, isVisible: false }) },
      };
    }
    throw new Error(`Unexpected request: ${config.method} ${config.url}`);
  };

  await act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, { value: authValue({ isSignedIn: true, role: 'ADMIN', isAdmin: true, isStaffOrAdmin: true, currentUserId: 1 }) },
          h(MemoryRouter, { initialEntries: ['/admin/reviews'] },
            h(Routes, null, h(Route, { path: '/admin/reviews', element: h(AdminReviews) })),
          ),
        ),
      ),
    );
  });
  await settle();

  const nextBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Trang sau');
  assert.ok(nextBtn, 'Expected next page button');
  await act(async () => { nextBtn.click(); });
  await settle();
  assert.match(document.body.textContent, /Trang 2 \/ 2/);

  const hideBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('Ẩn đánh giá'));
  await act(async () => { hideBtn.click(); });
  await settle();

  const adminReviewGets = requests.filter((r) => r.method === 'get' && r.url === '/admin/reviews');
  assert.equal(adminReviewGets.at(-1)?.params?.page, 0);
  assert.ok(adminReviewGets.filter((r) => r.params?.page === 0).length >= 2);
  assert.match(document.body.textContent, /SOOPI-2026-0001/);
});
