import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let server, lib, api, ProductDetail, requests;

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  lib = await server.ssrLoadModule('/src/lib/productSearch.ts');
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  ({ ProductDetail } = await server.ssrLoadModule('/src/pages/ProductDetail.tsx'));
});

after(async () => { await server?.close(); });

beforeEach(() => {
  requests = [];
  api.defaults.adapter = async config => {
    requests.push(config);
    return { config, data: { success: true, data: {} }, status: 200, statusText: 'OK', headers: {} };
  };
});

const sampleDetail = {
  id: 1,
  name: 'CPU AMD Ryzen 7 7800X3D',
  slug: 'cpu-amd-ryzen-7-7800x3d',
  description: 'CPU gaming hiệu năng cao với 3D V-Cache.',
  warrantyMonths: 36,
  conditionType: 'NEW_FULLBOX',
  status: 'ACTIVE',
  avgRating: 4.9,
  reviewCount: 2,
  categoryId: 1,
  categoryName: 'CPU',
  brandId: 2,
  brandName: 'AMD',
  variants: [
    {
      id: 10,
      sku: 'AMD-7800X3D-BOX',
      variantName: 'Box chính hãng',
      listPrice: 10990000,
      salePrice: 9890000,
      stockQuantity: 8,
      lowStockThreshold: 2,
      active: true,
    },
    {
      id: 11,
      sku: 'AMD-7800X3D-TRAY',
      variantName: 'Tray',
      listPrice: 9500000,
      salePrice: 9200000,
      stockQuantity: 0,
      lowStockThreshold: 2,
      active: true,
    },
  ],
  images: [
    { id: 100, variantId: null, imageUrl: 'https://img.example/7800x3d-main.png', primaryImage: true, sortOrder: 0 },
    { id: 101, variantId: null, imageUrl: 'https://img.example/7800x3d-side.png', primaryImage: false, sortOrder: 1 },
  ],
  specifications: [
    { id: 200, variantId: null, specAttributeId: 5, attributeName: 'Socket', attributeCode: 'socket', unit: null, valueText: 'AM5', valueNumber: null },
    { id: 201, variantId: 10, specAttributeId: 6, attributeName: 'TDP', attributeCode: 'tdp', unit: 'W', valueText: '120', valueNumber: 120 },
  ],
};

const sampleReviews = {
  items: [
    {
      id: 1,
      reviewerName: 'Nguyễn Văn A',
      rating: 5,
      comment: 'Chạy mát, FPS cao.',
      verifiedPurchase: true,
      createdAt: '2026-11-22T10:00:00Z',
    },
  ],
  meta: { page: 0, size: 5, totalElements: 1, totalPages: 1, sort: 'createdAt,desc' },
};

test('fetchProductDetail and fetchProductReviews call public endpoints without auth', async () => {
  api.defaults.adapter = async config => {
    requests.push(config);
    if (config.url === '/products/cpu-amd-ryzen-7-7800x3d') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: sampleDetail } };
    }
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: { success: true, data: { items: sampleReviews.items }, meta: sampleReviews.meta },
    };
  };

  const detail = await lib.fetchProductDetail('cpu-amd-ryzen-7-7800x3d');
  const reviews = await lib.fetchProductReviews('cpu-amd-ryzen-7-7800x3d', 0, 5);

  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, '/products/cpu-amd-ryzen-7-7800x3d');
  assert.equal(requests[0].headers.get('Authorization'), undefined);
  assert.equal(detail.variants.length, 2);
  assert.equal(requests[1].url, '/products/cpu-amd-ryzen-7-7800x3d/reviews');
  assert.deepEqual(requests[1].params, { page: 0, size: 5 });
  assert.equal(reviews.items[0].reviewerName, 'Nguyễn Văn A');
});

test('ProductDetail renders gallery, price, SKU variants, stock, specs table, and reviews', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['catalog', 'product-detail', 'cpu-amd-ryzen-7-7800x3d'], sampleDetail);
  client.setQueryData(['catalog', 'product-reviews', 'cpu-amd-ryzen-7-7800x3d', 0], sampleReviews);

  const html = renderToString(
    h(QueryClientProvider, { client },
      h(MemoryRouter, { initialEntries: ['/products/cpu-amd-ryzen-7-7800x3d'] },
        h(Routes, null, h(Route, { path: '/products/:idOrSlug', element: h(ProductDetail) })))),
  );

  assert.match(html, /CPU AMD Ryzen 7 7800X3D/);
  assert.match(html, /AMD-7800X3D-BOX/);
  assert.match(html, /9\.890\.000/);
  assert.match(html, /10\.990\.000/);
  assert.match(html, /Còn hàng \(8 sản phẩm\)/);
  assert.match(html, /Box chính hãng/);
  assert.match(html, /Tray/);
  assert.match(html, /https:\/\/img\.example\/7800x3d-main\.png/);
  assert.match(html, /https:\/\/img\.example\/7800x3d-side\.png/);
  assert.match(html, /Socket/);
  assert.match(html, /AM5/);
  assert.match(html, /120 W/);
  assert.match(html, /Nguyễn Văn A/);
  assert.match(html, /Đã mua hàng tại Soopi Shop/);
  assert.match(html, /Thêm vào giỏ/);
  assert.match(html, /Chạy mát, FPS cao\./);
});
