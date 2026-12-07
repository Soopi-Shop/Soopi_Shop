import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { act, createElement as h } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let server, api, AdminVouchers, VoucherApplyBox, AuthContext, functions, createRoot, root, client, dom;
let requests, vouchers, failApply;

const sampleVoucher = (id, code, active = true) => ({
  id,
  code,
  name: `Khuyến mãi ${code}`,
  discountType: 'PERCENT',
  discountValue: 10,
  maxDiscountAmount: 500000,
  minOrderValue: 1000000,
  usageLimit: 50,
  usedCount: 2,
  perUserLimit: 1,
  applicableCategoryId: null,
  applicableCategoryName: null,
  startAt: '2026-12-01T00:00:00Z',
  endAt: '2026-12-31T23:59:59Z',
  active,
  createdAt: '2026-12-01T00:00:00Z',
});

const settle = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 35));
  });
};
const button = (label, scope = document) =>
  [...scope.querySelectorAll('button')].find(el => el.textContent.trim() === label);
const click = async el => {
  assert.ok(el);
  await act(async () => {
    el.click();
  });
  await settle();
};
const setInputValue = async (el, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/admin/vouchers' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  ({ createRoot } = await import('react-dom/client'));
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  ({ AdminVouchers } = await server.ssrLoadModule('/src/pages/AdminVouchers.tsx'));
  ({ VoucherApplyBox } = await server.ssrLoadModule('/src/components/VoucherApplyBox.tsx'));
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  functions = await server.ssrLoadModule('/src/lib/vouchers.ts');
});

beforeEach(() => {
  requests = [];
  vouchers = [sampleVoucher(1, 'SOOPI10', true), sampleVoucher(2, 'TET2026', false)];
  failApply = false;
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  root = createRoot(document.getElementById('root'));
  api.defaults.adapter = async config => {
    requests.push(config);
    assert.equal(config.headers.get('Authorization'), 'Bearer current-token');
    if (config.url === '/cart/apply-voucher') {
      if (failApply) {
        throw {
          isAxiosError: true,
          config,
          response: { status: 422, data: { error: { code: 'VOUCHER_EXPIRED' } } },
        };
      }
      return {
        config,
        data: {
          success: true,
          data: {
            voucher: { id: 1, code: 'SOOPI10', name: 'Giảm 10%', discountType: 'PERCENT', discountValue: 10, maxDiscountAmount: null },
            subtotalAmount: 3000000,
            voucherDiscount: 300000,
            shippingFee: 0,
            finalTotal: 2700000,
          },
        },
        status: 200,
        statusText: 'OK',
        headers: {},
      };
    }
    if (config.method === 'post') {
      const body = JSON.parse(config.data);
      const created = { ...sampleVoucher(3, body.code, body.active), ...body, id: 3 };
      vouchers = [created, ...vouchers];
      return { config, data: { success: true, data: created }, status: 201, statusText: 'Created', headers: {} };
    }
    if (config.method === 'patch') {
      const id = Number(config.url.split('/')[3]);
      const body = JSON.parse(config.data);
      vouchers = vouchers.map(v => (v.id === id ? { ...v, active: body.active } : v));
      return {
        config,
        data: { success: true, data: vouchers.find(v => v.id === id) },
        status: 200,
        statusText: 'OK',
        headers: {},
      };
    }
    const filtered = vouchers.filter(v =>
      config.params.active === undefined ? true : v.active === config.params.active,
    );
    return {
      config,
      data: {
        success: true,
        data: { items: filtered, page: 0, size: 20, totalElements: filtered.length, totalPages: 1 },
      },
      status: 200,
      statusText: 'OK',
      headers: {},
    };
  };
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
});
after(async () => {
  await server?.close();
  dom?.window.close();
});

async function mountAdmin() {
  await act(async () =>
    root.render(
      h(
        QueryClientProvider,
        { client },
        h(
          AuthContext.Provider,
          { value: { currentUserId: 1, isAdmin: true, getToken: async () => 'current-token' } },
          h(AdminVouchers),
        ),
      ),
    ),
  );
  await settle();
}

test('AdminVouchers loads list, toggles status, and creates a new voucher', async () => {
  await mountAdmin();
  assert.match(document.body.textContent, /Quản lý Voucher/);
  assert.equal(document.querySelectorAll('tbody tr').length, 2);

  await click(button('Tắt', document.querySelectorAll('tbody tr')[0]));
  assert.equal(vouchers[0].active, false);
  assert.match(document.body.textContent, /Đã tắt voucher SOOPI10/);

  await click(button('+ Tạo voucher'));
  const dialog = document.querySelector('dialog');
  assert.equal(dialog.open, true);
  const inputs = dialog.querySelectorAll('input');
  await setInputValue(inputs[0], 'NEW50K');
  await setInputValue(inputs[1], 'Giảm 50K');
  await click(button('Lưu voucher', dialog));
  assert.equal(requests.filter(r => r.method === 'post' && r.url === '/admin/vouchers').length, 1);
  assert.equal(vouchers[0].code, 'NEW50K');
});

test('VoucherApplyBox applies voucher and shows backend error when expired', async () => {
  let appliedResult = null;
  await act(async () =>
    root.render(
      h(
        QueryClientProvider,
        { client },
        h(
          AuthContext.Provider,
          { value: { currentUserId: 2, isAdmin: false, getToken: async () => 'current-token' } },
          h(VoucherApplyBox, {
            applied: appliedResult,
            onApplied: res => {
              appliedResult = res;
            },
          }),
        ),
      ),
    ),
  );
  await settle();

  const input = document.querySelector('input');
  await setInputValue(input, 'SOOPI10');
  await click(button('Áp dụng'));
  const request = requests.find(entry => entry.url === '/cart/apply-voucher');
  assert.deepEqual(JSON.parse(request.data), { voucherCode: 'SOOPI10' });
  assert.equal(appliedResult?.voucherDiscount, 300000);
  assert.equal(appliedResult?.finalTotal, 2700000);

  failApply = true;
  await click(button('Áp dụng'));
  assert.match(document.querySelector('[role="alert"]').textContent, /đã hết hạn sử dụng/);
});

test('missing token prevents voucher requests', async () => {
  await assert.rejects(functions.listVouchers(async () => null, { query: '', active: '', page: 0 }));
  await assert.rejects(functions.applyVoucher(async () => null, { voucherCode: 'SOOPI10' }));
  assert.equal(requests.length, 0);
});
