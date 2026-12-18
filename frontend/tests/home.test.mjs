import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let server, Home, Promotions, MainLayout, media;

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  ({ Home } = await server.ssrLoadModule('/src/pages/Home.tsx'));
  ({ Promotions } = await server.ssrLoadModule('/src/pages/Promotions.tsx'));
  ({ MainLayout } = await server.ssrLoadModule('/src/layouts/MainLayout.tsx'));
  media = await server.ssrLoadModule('/src/lib/catalogMedia.ts');
});

after(async () => {
  await server?.close();
});

const sampleProduct = (id, overrides = {}) => ({
  id,
  name: `Sản phẩm ${id}`,
  slug: `san-pham-${id}`,
  categoryId: 1,
  categoryName: 'CPU',
  brandId: 2,
  brandName: 'AMD',
  conditionType: 'NEW_FULLBOX',
  status: 'ACTIVE',
  minSalePrice: 9890000,
  minListPrice: 10990000,
  primaryImageUrl: null,
  avgRating: 4.8,
  reviewCount: 3,
  inStock: true,
  createdAt: '2026-12-01T00:00:00Z',
  soldCount: 0,
  ...overrides,
});

test('catalogMedia preserves real URLs and replaces null/placehold.co with studio hardware images', () => {
  assert.equal(media.resolveProductImage('https://img/2.png', 'CPU'), 'https://img/2.png');
  assert.equal(media.resolveProductImage('/custom/photo.webp', 'GPU'), '/custom/photo.webp');
  assert.equal(media.resolveProductImage('https://placehold.co/600x600?text=CPU', 'CPU'), '/images/products/cpu.jpg');
  assert.equal(media.resolveProductImage(null, 'Card đồ họa RTX 4070'), '/images/products/gpu.jpg');
  assert.equal(media.getCategoryBentoImage('cpu'), '/images/categories/cpu.jpg');
  assert.equal(media.getCategoryBentoImage('ram'), '/images/categories/ram.jpg');
});

test('MainLayout renders 54px nav with Khuyến mãi link to /promotions', () => {
  const html = renderToString(h(MemoryRouter, null, h(MainLayout)));
  const navMatch = html.match(/<nav aria-label="Main navigation"[\s\S]*?<\/nav>/);
  assert.ok(navMatch);
  assert.match(html, /href="\/promotions"/);
  assert.match(html, /Khuyến mãi/);
  assert.doesNotMatch(navMatch[0], /So sánh/);
  assert.doesNotMatch(html.split('<footer')[0], /So sánh cấu hình/);
});

test('Home renders real weighted rating metrics, hero carousel controls, budget band, and category bands', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const showcase = {
    items: [
      sampleProduct(1, { avgRating: 5.0, reviewCount: 3, soldCount: 2, primaryImageUrl: 'https://placehold.co/600x600?text=CPU' }),
      sampleProduct(2, {
        name: 'VGA RTX 4070 Super',
        slug: 'vga-rtx-4070-super',
        categoryId: 2,
        categoryName: 'GPU',
        avgRating: 4.5,
        reviewCount: 2,
        soldCount: 1,
        primaryImageUrl: 'https://img.example/gpu.png',
      }),
      sampleProduct(3, {
        name: 'Chuột Logitech G304',
        slug: 'chuot-logitech-g304',
        categoryId: 9,
        categoryName: 'Phụ kiện',
        minSalePrice: 790000,
        minListPrice: 990000,
        reviewCount: 0,
        soldCount: 3,
      }),
    ],
    meta: { page: 0, size: 100, totalElements: 3, totalPages: 1, sort: 'createdAt,desc' },
  };
  client.setQueryData(['catalog', 'categories'], [
    { id: 1, parentId: null, name: 'Vi xử lý (CPU)', slug: 'cpu', description: null },
    { id: 2, parentId: null, name: 'Card đồ họa (GPU)', slug: 'gpu', description: null },
    { id: 9, parentId: null, name: 'Phụ kiện', slug: 'phu-kien', description: null },
  ]);
  client.setQueryData(['catalog', 'brands', null], [
    { id: 2, name: 'AMD', slug: 'amd', logoUrl: null, productCount: 12 },
  ]);
  client.setQueryData(['catalog', 'showcase'], showcase);

  const summary = media.computeCatalogRatingSummary(showcase, 1);
  assert.equal(summary.totalReviews, 5);
  assert.equal(Number(summary.weightedAvg.toFixed(2)), 4.8);

  const html = renderToString(
    h(QueryClientProvider, { client }, h(MemoryRouter, null, h(Home))),
  );

  assert.match(html, /4\.80\/5 · 5 đánh giá xác thực trên 3 linh kiện/);
  assert.doesNotMatch(html, /4\.000\+/);
  assert.match(html, /Banner tiếp theo/);
  assert.match(html, /CẤU HÌNH ĐỈNH CAO/);
  assert.match(html, /Giá học sinh - sinh viên/);
  assert.match(html, /Chuột Logitech G304/);
  assert.match(html, /Đã bán <!-- -->3/);
  assert.match(html, /href="\/products\?brandIds=2"/);
  assert.match(html, /href="\/products\?categoryId=1"/);
  assert.match(html, /src="\/images\/categories\/cpu\.jpg"/);
  assert.match(html, /src="\/images\/products\/cpu\.jpg"/);
  assert.match(html, /src="https:\/\/img\.example\/gpu\.png"/);
});

test('Home falls back cleanly when reviewCount is 0 across all products', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['catalog', 'categories'], []);
  client.setQueryData(['catalog', 'brands', null], [
    { id: 2, name: 'AMD', slug: 'amd', logoUrl: null, productCount: 5 },
  ]);
  client.setQueryData(['catalog', 'showcase'], {
    items: [sampleProduct(1, { avgRating: 0, reviewCount: 0 })],
    meta: { page: 0, size: 100, totalElements: 1, totalPages: 1, sort: 'createdAt,desc' },
  });

  const html = renderToString(
    h(QueryClientProvider, { client }, h(MemoryRouter, null, h(Home))),
  );

  assert.match(html, /1 linh kiện chính hãng · 1 thương hiệu đối tác/);
  assert.doesNotMatch(html, /NaN/);
});

test('Promotions renders active public vouchers and discounted products', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['vouchers', 'public-active'], [
    {
      code: 'GPU500K',
      name: 'Giảm 500K cho VGA từ 8 triệu',
      discountType: 'FIXED',
      discountValue: 500000,
      maxDiscountAmount: null,
      minOrderValue: 8000000,
      applicableCategoryId: 2,
      applicableCategoryName: 'GPU (Card màn hình)',
      startAt: '2026-12-01T00:00:00Z',
      endAt: '2026-12-31T23:59:59Z',
    },
  ]);
  client.setQueryData(['catalog', 'showcase'], {
    items: [sampleProduct(10, { name: 'VGA ASUS RTX 4070' })],
    meta: { page: 0, size: 100, totalElements: 1, totalPages: 1, sort: 'createdAt,desc' },
  });

  const html = renderToString(
    h(QueryClientProvider, { client }, h(MemoryRouter, null, h(Promotions))),
  );
  assert.match(html, /GPU500K/);
  assert.match(html, /Giảm 500K cho VGA từ 8 triệu/);
  assert.match(html, /VGA ASUS RTX 4070/);
  assert.doesNotMatch(html, /GPU \(Card màn hình\)/);
  assert.equal(media.formatCategoryName('CPU (Vi xử lý)'), 'CPU');
  assert.equal(media.formatCategoryName('SSD/HDD (Ổ cứng)'), 'SSD/HDD');
  assert.equal(media.formatCategoryName('Tản nhiệt'), 'Tản nhiệt');
});
