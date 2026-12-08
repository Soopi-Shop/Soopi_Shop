import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { act, createElement as h, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let server, api, AdminVouchers, VoucherApplyBox, AuthContext, functions, createRoot, root, client, dom;
let requests, vouchers, failApply, failStatus;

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
  failStatus = false;
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  root = createRoot(document.getElementById('root'));
  api.defaults.adapter = async config => {
    requests.push(config);
    if (config.url === '/categories') {
      return { config, data: { success: true, data: [
        { id: 2, parentId: null, name: 'Phụ kiện', slug: 'phu-kien', description: null },
      ] }, status: 200, statusText: 'OK', headers: {} };
    }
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
      if (failStatus) throw { isAxiosError: true, config,
        response: { status: 409, data: { error: { message: 'Không thể cập nhật trạng thái' } } } };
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
        data: { items: filtered.slice(config.params.page * 20, (config.params.page + 1) * 20),
          page: config.params.page, size: 20, totalElements: filtered.length, totalPages: Math.ceil(filtered.length / 20) },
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

test('failed status change clears the previous success banner', async () => {
  await mountAdmin();
  await click(button('Tắt', document.querySelector('tbody tr')));
  assert.match(document.body.textContent, /Đã tắt voucher SOOPI10/);
  failStatus = true;
  await click(button('Bật', document.querySelector('tbody tr')));
  assert.ok(document.querySelector('[role="alert"]'));
  assert.doesNotMatch(document.body.textContent, /Đã tắt voucher SOOPI10/);
});

const formField = text => [...document.querySelectorAll('dialog label')]
  .find(label => label.textContent.trim().startsWith(text))?.querySelector('input, select');
const submitDialog = async () => {
  await act(async () => document.querySelector('dialog form')
    .dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
  await settle();
};

test('voucher form rejects invalid codes, blank names and inconsistent usage limits before sending', async () => {
  await mountAdmin();
  await click(button('+ Tạo voucher'));
  await setInputValue(formField('Mã voucher'), 'BAD!');
  await setInputValue(formField('Tên chương trình'), 'Khuyến mãi');
  await submitDialog();
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /Mã gồm/);
  await setInputValue(formField('Mã voucher'), 'VALID');
  await setInputValue(formField('Tên chương trình'), '   ');
  await submitDialog();
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /Tên chương trình/);
  await setInputValue(formField('Tên chương trình'), 'Khuyến mãi');
  await setInputValue(formField('Tổng lượt'), '2');
  await setInputValue(formField('Lượt dùng /'), '3');
  await submitDialog();
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /Lượt dùng/);
  assert.equal(requests.filter(r => r.method === 'post').length, 0);
});

test('edit prevents lowering total usage below used count and loads category choices', async () => {
  await mountAdmin();
  await click(button('Sửa', document.querySelector('tbody tr')));
  assert.match(formField('Danh mục áp dụng').textContent, /Phụ kiện/);
  await setInputValue(formField('Tổng lượt'), '1');
  await submitDialog();
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /ít nhất 2/);
  assert.equal(requests.filter(r => r.method === 'put').length, 0);
});

test('shrinking results on the last page returns to a valid page', async () => {
  vouchers = Array.from({ length: 21 }, (_, i) => sampleVoucher(i + 1, `CODE${i}`));
  await mountAdmin();
  await click(button('Trang sau'));
  assert.match(document.body.textContent, /Trang 2 \/ 2/);
  vouchers = vouchers.slice(0, 1);
  await act(async () => { await client.invalidateQueries({ queryKey: ['admin-vouchers'] }); });
  await settle();
  assert.match(document.body.textContent, /Trang 1 \/ 1/);
  assert.equal(document.querySelectorAll('tbody tr').length, 1);
});

test('failed replacement keeps applied voucher visible, editing clears error, and parent reset clears input', async () => {
  function Harness() {
    const [applied, setApplied] = useState(null);
    return h('div', null,
      h(VoucherApplyBox, { applied, onApplied: setApplied, onCleared: () => setApplied(null) }),
      h('button', { onClick: () => setApplied(null) }, 'Giỏ hàng thay đổi'));
  }
  await act(async () => root.render(h(QueryClientProvider, { client },
    h(AuthContext.Provider, { value: { getToken: async () => 'current-token' } }, h(Harness)))));
  await setInputValue(document.querySelector('input'), 'SOOPI10');
  await click(button('Áp dụng'));
  assert.match(document.querySelector('[role="status"]').textContent, /Đã áp dụng mã SOOPI10/);
  await click(button('Giỏ hàng thay đổi'));
  assert.equal(document.querySelector('input').value, '');
  await setInputValue(document.querySelector('input'), 'SOOPI10');
  await click(button('Áp dụng'));
  failApply = true;
  await setInputValue(document.querySelector('input'), 'EXPIRED');
  await click(button('Áp dụng'));
  assert.match(document.querySelector('[role="alert"]').textContent, /đã hết hạn/);
  assert.match(document.querySelector('[role="status"]').textContent, /Đã áp dụng mã SOOPI10/);
  await setInputValue(document.querySelector('input'), 'NEXT');
  assert.equal(document.querySelector('[role="alert"]'), null);
  await click(button('Giỏ hàng thay đổi'));
  assert.equal(document.querySelector('input').value, '');
  assert.equal(document.querySelector('[role="status"]'), null);
});

test('clearing a voucher ignores a late successful replacement response', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const adapter = api.defaults.adapter;
  api.defaults.adapter = async config => { await gate; return adapter(config); };
  let appliedCalls = 0;
  function Harness() {
    const [applied, setApplied] = useState({ voucher: sampleVoucher(1, 'OLD'),
      subtotalAmount: 1000000, voucherDiscount: 100000, shippingFee: 30000, finalTotal: 930000 });
    return h(VoucherApplyBox, { applied,
      onApplied: result => { appliedCalls += 1; setApplied(result); },
      onCleared: () => setApplied(null) });
  }
  await act(async () => root.render(h(QueryClientProvider, { client },
    h(AuthContext.Provider, { value: { getToken: async () => 'current-token' } }, h(Harness)))));
  await setInputValue(document.querySelector('input'), 'NEW');
  await click(button('Áp dụng'));
  await click(button('Gỡ mã'));
  await act(async () => { release(); });
  await settle();
  assert.equal(appliedCalls, 0);
  assert.equal(document.querySelector('[role="status"]'), null);
  assert.equal(document.querySelector('input').value, '');
});
