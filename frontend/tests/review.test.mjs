import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let dom, server, createRoot, root, client, AuthContext, RequireAdmin, AdminLayout, AdminReviews, ProductDetail, ToastViewport, clearToasts, api, requests;

// Wait for 3 consecutive idle ticks so dependent queries scheduled via TanStack Query's async notifications can start and finish.
const settle = async () => {
  const deadline = Date.now() + 5000;
  let idleTicks = 0;
  while (idleTicks < 3 && Date.now() < deadline) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 35)); });
    idleTicks = client.isFetching() || client.isMutating() ? 0 : idleTicks + 1;
  }
};

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/products/ryzen-7800x3d' });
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
  ({ RequireAdmin } = await server.ssrLoadModule('/src/components/RequireAdmin.tsx'));
  ({ AdminLayout } = await server.ssrLoadModule('/src/layouts/AdminLayout.tsx'));
  ({ AdminReviews } = await server.ssrLoadModule('/src/pages/AdminReviews.tsx'));
  ({ ProductDetail } = await server.ssrLoadModule('/src/pages/ProductDetail.tsx'));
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
});

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  clearToasts();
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
            h(ToastViewport),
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
            h(ToastViewport),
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
            h(ToastViewport),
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

  assert.match(document.body.textContent, /Quản lý đánh giá/);
  assert.match(document.body.textContent, /1 đánh giá/);
  assert.match(document.body.textContent, /Trung bình 5,00 · 1 đánh giá/);
  assert.doesNotMatch(document.body.textContent, /Đã mua hàng/);

  const toggleSwitch = document.querySelector('button[role="switch"]');
  assert.ok(toggleSwitch, 'Expected visibility switch');
  assert.equal(toggleSwitch.getAttribute('aria-checked'), 'true');
  assert.equal(
    toggleSwitch.getAttribute('aria-label'),
    'Hiển thị đánh giá của Nguyễn Văn An về AMD Ryzen 7 7800X3D',
  );

  await act(async () => { toggleSwitch.click(); });
  await settle();

  assert.deepEqual(patchPayload, { isVisible: false });
  assert.match(document.body.textContent, /Đã ẩn đánh giá của Nguyễn Văn An về AMD Ryzen 7 7800X3D\./);
  assert.equal(document.querySelector('button[role="switch"]')?.getAttribute('aria-checked'), 'false');

  // Toggle back on sends { isVisible: true }
  const reEnableSwitch = document.querySelector('button[role="switch"]');
  assert.ok(reEnableSwitch, 'Expected visibility switch for re-enabling');
  await act(async () => { reEnableSwitch.click(); });
  await settle();

  assert.deepEqual(patchPayload, { isVisible: true });
  assert.match(document.body.textContent, /Đã hiện lại đánh giá của Nguyễn Văn An về AMD Ryzen 7 7800X3D\./);
  assert.equal(document.querySelector('button[role="switch"]')?.getAttribute('aria-checked'), 'true');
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
            h(ToastViewport),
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

  const toggleSwitch = document.querySelector('button[role="switch"]');
  assert.ok(toggleSwitch, 'Expected visibility switch');
  await act(async () => { toggleSwitch.click(); });
  await settle();

  const adminReviewGets = requests.filter((r) => r.method === 'get' && r.url === '/admin/reviews');
  assert.equal(adminReviewGets.at(-1)?.params?.page, 0);
  assert.ok(adminReviewGets.filter((r) => r.params?.page === 0).length >= 2);
  assert.match(document.body.textContent, /SOOPI-2026-0001/);
});

test('AdminReviews shows alert and preserves switch state when visibility PATCH fails', async () => {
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
          data: { items: [sampleAdminReview({ isVisible: true })] },
          meta: { page: 0, size: 20, totalElements: 1, totalPages: 1, sort: 'createdAt,desc' },
        },
      };
    }
    if (config.method === 'patch' && config.url === '/admin/reviews/1/visibility') {
      throw Object.assign(new Error('Server error'), { isAxiosError: true, response: { status: 500 } });
    }
    throw new Error(`Unexpected request: ${config.method} ${config.url}`);
  };

  await act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, { value: authValue({ isSignedIn: true, role: 'ADMIN', isAdmin: true, isStaffOrAdmin: true, currentUserId: 1 }) },
          h(MemoryRouter, { initialEntries: ['/admin/reviews'] },
            h(ToastViewport),
            h(Routes, null, h(Route, { path: '/admin/reviews', element: h(AdminReviews) })),
          ),
        ),
      ),
    );
  });
  await settle();

  const toggleSwitch = document.querySelector('button[role="switch"]');
  assert.ok(toggleSwitch, 'Expected visibility switch');
  assert.equal(toggleSwitch.getAttribute('aria-checked'), 'true');

  await act(async () => { toggleSwitch.click(); });
  await settle();

  const alertEl = document.querySelector('[role="alert"]');
  assert.ok(alertEl, 'Expected alert element after PATCH failure');
  assert.match(alertEl.textContent, /Máy chủ đang gặp sự cố/);
  assert.equal(document.querySelector('button[role="switch"]')?.getAttribute('aria-checked'), 'true');
});

test('AdminReviews renders long comment toggle, zero-review label, and unverified purchase note', async () => {
  const longComment = 'A'.repeat(220);
  const multiLineComment = 'Dòng 1\nDòng 2\nDòng 3\nDòng 4\nDòng 5';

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
          data: {
            items: [
              sampleAdminReview({
                id: 101,
                productAvgRating: 0,
                productReviewCount: 0,
                comment: longComment,
                isVerifiedPurchase: false,
                createdAt: '2026-01-05T10:00:00Z',
              }),
              sampleAdminReview({
                id: 102,
                productAvgRating: 4.5,
                productReviewCount: 2,
                comment: multiLineComment,
                isVerifiedPurchase: true,
              }),
              sampleAdminReview({
                id: 103,
                comment: null,
                isVerifiedPurchase: true,
              }),
            ],
          },
          meta: { page: 0, size: 20, totalElements: 3, totalPages: 1, sort: 'createdAt,desc' },
        },
      };
    }
    throw new Error(`Unexpected request: ${config.method} ${config.url}`);
  };

  await act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, { value: authValue({ isSignedIn: true, role: 'ADMIN', isAdmin: true, isStaffOrAdmin: true, currentUserId: 1 }) },
          h(MemoryRouter, { initialEntries: ['/admin/reviews'] },
            h(ToastViewport),
            h(Routes, null, h(Route, { path: '/admin/reviews', element: h(AdminReviews) })),
          ),
        ),
      ),
    );
  });
  await settle();

  const text = document.body.textContent;
  assert.match(text, /3 đánh giá/);
  assert.match(text, /Chưa có đánh giá hiển thị/);
  assert.match(text, /Trung bình 4,50 · 2 đánh giá/);
  assert.match(text, /Chưa xác minh mua hàng/);
  assert.doesNotMatch(text, /Đã mua hàng/);
  assert.match(text, /05\/01\/2026/);
  assert.match(text, /Không có nhận xét/);
  assert.doesNotMatch(text, /\(5\/5\)/);

  const ratingImg = document.querySelector('[role="img"][aria-label="5 trên 5 sao"]');
  assert.ok(ratingImg, 'Expected star rating with role="img" and aria-label');

  const expandButtons = Array.from(document.querySelectorAll('button')).filter(
    (b) => b.textContent === 'Xem thêm',
  );
  assert.equal(expandButtons.length, 2);
  assert.equal(expandButtons[0].getAttribute('aria-expanded'), 'false');
  assert.equal(expandButtons[1].getAttribute('aria-expanded'), 'false');
  assert.ok(expandButtons[0].previousElementSibling?.className.includes('line-clamp-3'));
  assert.ok(expandButtons[1].previousElementSibling?.className.includes('line-clamp-3'));

  await act(async () => { expandButtons[0].click(); });
  assert.equal(expandButtons[0].textContent, 'Thu gọn');
  assert.equal(expandButtons[0].getAttribute('aria-expanded'), 'true');
  assert.equal(expandButtons[0].previousElementSibling?.className.includes('line-clamp-3'), false);
  // Second row remains collapsed independently
  assert.equal(expandButtons[1].textContent, 'Xem thêm');
  assert.equal(expandButtons[1].getAttribute('aria-expanded'), 'false');
  assert.ok(expandButtons[1].previousElementSibling?.className.includes('line-clamp-3'));

  await act(async () => { expandButtons[0].click(); });
  assert.equal(expandButtons[0].textContent, 'Xem thêm');
  assert.equal(expandButtons[0].getAttribute('aria-expanded'), 'false');
  assert.ok(expandButtons[0].previousElementSibling?.className.includes('line-clamp-3'));
});

test('AdminReviews filter comboboxes pass visible and rating params to the API', async () => {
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
          data: { items: [sampleAdminReview()] },
          meta: { page: 0, size: 20, totalElements: 1, totalPages: 1, sort: 'createdAt,desc' },
        },
      };
    }
    throw new Error(`Unexpected request: ${config.method} ${config.url}`);
  };

  await act(async () => {
    root.render(
      h(QueryClientProvider, { client },
        h(AuthContext.Provider, { value: authValue({ isSignedIn: true, role: 'ADMIN', isAdmin: true, isStaffOrAdmin: true, currentUserId: 1 }) },
          h(MemoryRouter, { initialEntries: ['/admin/reviews'] },
            h(ToastViewport),
            h(Routes, null, h(Route, { path: '/admin/reviews', element: h(AdminReviews) })),
          ),
        ),
      ),
    );
  });
  await settle();

  assert.equal(document.querySelector('select'), null);
  const findCombobox = (labelText) =>
    [...document.querySelectorAll('button[role="combobox"]')].find((btn) => {
      const labelledBy = btn.getAttribute('aria-labelledby');
      const labelEl = labelledBy ? document.getElementById(labelledBy) : null;
      return labelEl?.textContent.trim() === labelText;
    });

  const statusTrigger = findCombobox('Trạng thái');
  assert.ok(statusTrigger);
  await act(async () => { statusTrigger.click(); });
  const hiddenOption = [...document.querySelectorAll('[role="option"]')].find((el) => el.textContent.trim() === 'Đã ẩn');
  assert.ok(hiddenOption);
  await act(async () => { hiddenOption.click(); });
  await settle();

  let reviewReqs = requests.filter((r) => r.method === 'get' && r.url === '/admin/reviews');
  assert.equal(reviewReqs.at(-1)?.params?.visible, false);
  assert.equal(reviewReqs.at(-1)?.params?.page, 0);

  const ratingTrigger = findCombobox('Số sao');
  assert.ok(ratingTrigger);
  await act(async () => { ratingTrigger.click(); });
  const fourStarsOption = [...document.querySelectorAll('[role="option"]')].find((el) => el.textContent.trim() === '4 sao');
  assert.ok(fourStarsOption);
  await act(async () => { fourStarsOption.click(); });
  await settle();

  reviewReqs = requests.filter((r) => r.method === 'get' && r.url === '/admin/reviews');
  assert.equal(reviewReqs.at(-1)?.params?.visible, false);
  assert.equal(reviewReqs.at(-1)?.params?.rating, 4);
  assert.equal(reviewReqs.at(-1)?.params?.page, 0);
});

test('AdminReviews filters by date range, sorts by rating and date, and resets dates and sort', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-06-15T12:00:00Z') });
  try {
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
            data: { items: [sampleAdminReview()] },
            meta: {
              page: config.params?.page ?? 0,
              size: 20,
              totalElements: 1,
              totalPages: 1,
              sort: config.params?.sort ?? 'createdAt,desc',
            },
          },
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    await act(async () => {
      root.render(
        h(QueryClientProvider, { client },
          h(AuthContext.Provider, { value: authValue({ isSignedIn: true, role: 'ADMIN', isAdmin: true, isStaffOrAdmin: true, currentUserId: 1 }) },
            h(MemoryRouter, { initialEntries: ['/admin/reviews'] },
              h(ToastViewport),
              h(Routes, null, h(Route, { path: '/admin/reviews', element: h(AdminReviews) })),
            ),
          ),
        ),
      );
    });
    await settle();

    const fromTrigger = document.querySelector('button[aria-label="Từ ngày"]');
    const toTrigger = document.querySelector('button[aria-label="Đến ngày"]');
    assert.ok(fromTrigger);
    assert.ok(toTrigger);
    assert.match(fromTrigger.textContent ?? '', /Chọn ngày/);
    assert.match(toTrigger.textContent ?? '', /Chọn ngày/);

    const headerButton = (label) =>
      [...document.querySelectorAll('table thead th button')].find((b) => b.textContent.trim() === label);
    const ratingBtn = headerButton('Đánh giá');
    const dateBtn = headerButton('Ngày');
    assert.ok(ratingBtn);
    assert.ok(dateBtn);
    assert.equal(dateBtn.closest('th')?.getAttribute('aria-sort'), 'descending');
    assert.equal(ratingBtn.closest('th')?.getAttribute('aria-sort'), 'none');

    // Pick a fromDate and verify toDate disables earlier dates
    await act(async () => { fromTrigger.click(); });
    const fromDialog = document.querySelector('[role="dialog"]');
    assert.ok(fromDialog);
    const day10 = [...fromDialog.querySelectorAll('button[data-date]')].find((b) => b.getAttribute('data-date')?.endsWith('-10'));
    assert.ok(day10);
    const chosenFrom = day10.getAttribute('data-date');
    assert.equal(chosenFrom, '2026-06-10');
    await act(async () => { day10.click(); });
    await settle();

    let reviewReqs = requests.filter((r) => r.method === 'get' && r.url === '/admin/reviews');
    assert.equal(reviewReqs.at(-1)?.params?.fromDate, chosenFrom);
    assert.equal(reviewReqs.at(-1)?.params?.page, 0);

    await act(async () => { toTrigger.click(); });
    const toDialog = document.querySelector('[role="dialog"]');
    assert.ok(toDialog);
    const day09 = [...toDialog.querySelectorAll('button[data-date]')].find((b) => b.getAttribute('data-date')?.endsWith('-09'));
    const day15 = [...toDialog.querySelectorAll('button[data-date]')].find((b) => b.getAttribute('data-date')?.endsWith('-15'));
    assert.equal(day09?.disabled, true);
    assert.ok(day15 && !day15.disabled);
    const chosenTo = day15.getAttribute('data-date');
    assert.equal(chosenTo, '2026-06-15');
    await act(async () => { day15.click(); });
    await settle();

    reviewReqs = requests.filter((r) => r.method === 'get' && r.url === '/admin/reviews');
    assert.equal(reviewReqs.at(-1)?.params?.fromDate, chosenFrom);
    assert.equal(reviewReqs.at(-1)?.params?.toDate, chosenTo);

    // Sort by rating: rating,desc -> rating,asc -> back to default createdAt,desc
    await act(async () => { ratingBtn.click(); });
    await settle();
    assert.equal(headerButton('Đánh giá'), ratingBtn);
    assert.equal(headerButton('Ngày'), dateBtn);
    assert.equal(requests.filter((r) => r.url === '/admin/reviews').at(-1)?.params?.sort, 'rating,desc');
    assert.equal(ratingBtn.closest('th')?.getAttribute('aria-sort'), 'descending');
    assert.equal(dateBtn.closest('th')?.getAttribute('aria-sort'), 'none');

    await act(async () => { ratingBtn.click(); });
    await settle();
    assert.equal(headerButton('Đánh giá'), ratingBtn);
    assert.equal(requests.filter((r) => r.url === '/admin/reviews').at(-1)?.params?.sort, 'rating,asc');

    await act(async () => { ratingBtn.click(); });
    await settle();
    assert.equal(headerButton('Đánh giá'), ratingBtn);
    assert.equal(requests.filter((r) => r.url === '/admin/reviews').at(-1)?.params?.sort, 'createdAt,desc');
    assert.equal(dateBtn.closest('th')?.getAttribute('aria-sort'), 'descending');

    // Sort by date toggles between desc and asc without clearing
    await act(async () => { dateBtn.click(); });
    await settle();
    assert.equal(headerButton('Ngày'), dateBtn);
    assert.equal(requests.filter((r) => r.url === '/admin/reviews').at(-1)?.params?.sort, 'createdAt,asc');
    assert.equal(dateBtn.closest('th')?.getAttribute('aria-sort'), 'ascending');

    // Reset clears dates and restores default sort createdAt,desc
    const resetBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Đặt lại');
    assert.ok(resetBtn);
    await act(async () => { resetBtn.click(); });
    await settle();

    reviewReqs = requests.filter((r) => r.method === 'get' && r.url === '/admin/reviews');
    assert.equal(reviewReqs.at(-1)?.params?.fromDate, undefined);
    assert.equal(reviewReqs.at(-1)?.params?.toDate, undefined);
    assert.equal(reviewReqs.at(-1)?.params?.sort, 'createdAt,desc');
    assert.match(fromTrigger.textContent ?? '', /Chọn ngày/);
    assert.match(toTrigger.textContent ?? '', /Chọn ngày/);
    assert.equal(headerButton('Đánh giá'), ratingBtn);
    assert.equal(headerButton('Ngày'), dateBtn);
    assert.equal(dateBtn.closest('th')?.getAttribute('aria-sort'), 'descending');
  } finally {
    mock.timers.reset();
  }
});
