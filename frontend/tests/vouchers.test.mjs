import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { act, createElement as h, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let server, api, AdminVouchers, VoucherApplyBox, ToastViewport, clearToasts, AuthContext, functions, createRoot, root, client, dom;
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
  assert.ok(el);
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};
const comboboxTrigger = (labelText, scope = document) =>
  [...scope.querySelectorAll('button[role="combobox"]')].find(btn => {
    const labelledBy = btn.getAttribute('aria-labelledby');
    const labelEl = labelledBy ? document.getElementById(labelledBy) : null;
    return labelEl?.textContent.trim().startsWith(labelText);
  });
const selectComboboxOption = async (labelText, optionLabel, scope = document) => {
  const trigger = comboboxTrigger(labelText, scope);
  assert.ok(trigger, `Combobox "${labelText}" not found`);
  await click(trigger);
  const listboxId = trigger.getAttribute('aria-controls');
  const listbox = listboxId ? document.getElementById(listboxId) : null;
  assert.ok(listbox, `Listbox for "${labelText}" not found`);
  const option = [...listbox.querySelectorAll('[role="option"]')]
    .find(el => el.textContent.trim() === optionLabel);
  assert.ok(option, `Option "${optionLabel}" not found in "${labelText}"`);
  await click(option);
};

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/admin/vouchers' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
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
  ({ ToastViewport } = await server.ssrLoadModule('/src/components/ToastViewport.tsx'));
  ({ clearToasts } = await server.ssrLoadModule('/src/lib/toast.ts'));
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
    if (config.method === 'put') {
      const id = Number(config.url.split('/')[3]);
      const body = JSON.parse(config.data);
      vouchers = vouchers.map(v => (v.id === id ? { ...v, ...body, id } : v));
      return {
        config,
        data: { success: true, data: vouchers.find(v => v.id === id) },
        status: 200,
        statusText: 'OK',
        headers: {},
      };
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
      (config.params.active === undefined ? true : v.active === config.params.active)
      && (config.params.discountType === undefined ? true : v.discountType === config.params.discountType),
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
  clearToasts();
  client.clear();
});
after(async () => {
  await server?.close();
  dom?.window.close();
});

async function mountAdmin(props = {}) {
  await act(async () =>
    root.render(
      h(
        QueryClientProvider,
        { client },
        h(
          AuthContext.Provider,
          { value: { currentUserId: 1, isAdmin: true, getToken: async () => 'current-token' } },
          h(MemoryRouter, null, h(AdminVouchers, props), h(ToastViewport)),
        ),
      ),
    ),
  );
  await settle();
}

test('AdminVouchers loads list, toggles status, and creates a new voucher', async () => {
  await mountAdmin();
  assert.match(document.body.textContent, /Quản lý voucher/);
  assert.equal(document.querySelectorAll('tbody tr').length, 2);

  const firstSwitch = document.querySelectorAll('tbody tr')[0].querySelector('button[role="switch"]');
  assert.ok(firstSwitch);
  assert.equal(firstSwitch.getAttribute('aria-checked'), 'true');
  assert.equal(firstSwitch.getAttribute('aria-label'), 'Bật voucher SOOPI10');
  await click(firstSwitch);
  assert.equal(vouchers[0].active, false);
  assert.match(document.body.textContent, /Đã tắt voucher SOOPI10/);

  await click(button('Tạo voucher'));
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

test('failed status change shows an error toast', async () => {
  await mountAdmin();
  await click(document.querySelector('tbody tr button[role="switch"]'));
  assert.match(document.body.textContent, /Đã tắt voucher SOOPI10/);
  failStatus = true;
  await click(document.querySelector('tbody tr button[role="switch"]'));
  assert.ok(document.querySelector('[role="alert"]'));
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
  await click(button('Tạo voucher'));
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
  const dialog = document.querySelector('dialog');
  const categoryTrigger = comboboxTrigger('Danh mục áp dụng', dialog);
  await click(categoryTrigger);
  const categoryListbox = document.getElementById(categoryTrigger.getAttribute('aria-controls'));
  assert.match(categoryListbox.textContent, /Phụ kiện/);
  await click(categoryTrigger);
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

test('renders all 5 voucher statuses in priority order using fixed now', async () => {
  const fixedNow = Date.parse('2026-12-15T12:00:00Z');
  vouchers = [
    {
      ...sampleVoucher(1, 'DISABLED1', false),
      startAt: '2026-11-01T00:00:00Z',
      endAt: '2026-12-01T00:00:00Z',
      usedCount: 50,
      usageLimit: 50,
    },
    {
      ...sampleVoucher(2, 'EXPIRED1', true),
      startAt: '2026-12-01T00:00:00Z',
      endAt: '2026-12-15T12:00:00Z',
      usedCount: 50,
      usageLimit: 50,
    },
    {
      ...sampleVoucher(3, 'EXHAUSTED1', true),
      startAt: '2026-12-20T00:00:00Z',
      endAt: '2026-12-31T23:59:59Z',
      usedCount: 10,
      usageLimit: 10,
    },
    {
      ...sampleVoucher(4, 'UPCOMING1', true),
      startAt: '2026-12-20T00:00:00Z',
      endAt: '2026-12-31T23:59:59Z',
      usedCount: 0,
      usageLimit: 10,
    },
    {
      ...sampleVoucher(5, 'ACTIVE1', true),
      startAt: '2026-12-01T00:00:00Z',
      endAt: '2026-12-31T23:59:59Z',
      usedCount: 2,
      usageLimit: 50,
    },
  ];

  await mountAdmin({ now: fixedNow });
  const rows = [...document.querySelectorAll('tbody tr')];
  assert.equal(rows.length, 5);

  const badgeOf = row => row.querySelectorAll('td')[6].querySelector('span');
  assert.equal(badgeOf(rows[0]).textContent.trim(), 'Đã tắt');
  assert.ok(badgeOf(rows[0]).classList.contains('bg-zinc-100'));

  assert.equal(badgeOf(rows[1]).textContent.trim(), 'Hết hạn');
  assert.ok(badgeOf(rows[1]).classList.contains('bg-red-100'));

  assert.equal(badgeOf(rows[2]).textContent.trim(), 'Hết lượt');
  assert.ok(badgeOf(rows[2]).classList.contains('bg-red-100'));

  assert.equal(badgeOf(rows[3]).textContent.trim(), 'Chưa bắt đầu');
  assert.ok(badgeOf(rows[3]).classList.contains('bg-amber-100'));

  assert.equal(badgeOf(rows[4]).textContent.trim(), 'Đang áp dụng');
  assert.ok(badgeOf(rows[4]).classList.contains('bg-green-100'));
});

test('status switch sends PATCH directly without confirmation for both disable and enable', async () => {
  await mountAdmin({ now: Date.parse('2026-12-15T12:00:00Z') });
  const rows = [...document.querySelectorAll('tbody tr')];
  const activeSwitch = rows[0].querySelector('button[role="switch"]');
  const inactiveSwitch = rows[1].querySelector('button[role="switch"]');

  assert.equal(activeSwitch.getAttribute('aria-checked'), 'true');
  assert.equal(inactiveSwitch.getAttribute('aria-checked'), 'false');

  await click(activeSwitch);
  assert.equal(document.querySelector('dialog'), null);
  let patchRequests = requests.filter(r => r.method === 'patch');
  assert.equal(patchRequests.length, 1);
  assert.equal(patchRequests[0].url, '/admin/vouchers/1/status');
  assert.deepEqual(JSON.parse(patchRequests[0].data), { active: false });

  await click(document.querySelectorAll('tbody tr')[1].querySelector('button[role="switch"]'));
  assert.equal(document.querySelector('dialog'), null);
  patchRequests = requests.filter(r => r.method === 'patch');
  assert.equal(patchRequests.length, 2);
  assert.equal(patchRequests[1].url, '/admin/vouchers/2/status');
  assert.deepEqual(JSON.parse(patchRequests[1].data), { active: true });
});

test('money inputs format 1500000 as 1.500.000, send numbers, and blank max discount sends null', async () => {
  await mountAdmin({ now: Date.parse('2026-12-15T12:00:00Z') });
  await click(button('Tạo voucher'));

  const minOrderInput = formField('Giá trị đơn tối thiểu (VNĐ)');
  const maxDiscountInput = formField('Giảm tối đa (VNĐ)');
  assert.ok(formField('Giá trị giảm (%)'));
  assert.equal(minOrderInput.getAttribute('type'), 'text');
  assert.equal(minOrderInput.getAttribute('inputmode'), 'numeric');

  await setInputValue(formField('Mã voucher'), 'PCT15');
  await setInputValue(formField('Tên chương trình'), 'Giảm phần trăm');
  await setInputValue(minOrderInput, '1500000');
  assert.equal(minOrderInput.value, '1.500.000');

  await setInputValue(maxDiscountInput, '300000');
  assert.equal(maxDiscountInput.value, '300.000');
  await setInputValue(maxDiscountInput, '');
  assert.equal(maxDiscountInput.value, '');

  await submitDialog();
  const postPercent = requests.find(r => r.method === 'post' && r.url === '/admin/vouchers');
  assert.ok(postPercent);
  const percentBody = JSON.parse(postPercent.data);
  assert.equal(percentBody.minOrderValue, 1500000);
  assert.equal(typeof percentBody.minOrderValue, 'number');
  assert.equal(percentBody.maxDiscountAmount, null);

  await click(button('Tạo voucher'));
  await selectComboboxOption('Loại giảm giá', 'Số tiền cố định (VNĐ)', document.querySelector('dialog'));
  const fixedDiscountInput = formField('Giá trị giảm (VNĐ)');
  assert.ok(fixedDiscountInput);
  assert.equal(formField('Giảm tối đa (VNĐ)'), undefined);

  await setInputValue(formField('Mã voucher'), 'FIX1500');
  await setInputValue(formField('Tên chương trình'), 'Giảm cố định');
  await setInputValue(fixedDiscountInput, '1500000');
  assert.equal(fixedDiscountInput.value, '1.500.000');

  await submitDialog();
  const posts = requests.filter(r => r.method === 'post' && r.url === '/admin/vouchers');
  assert.equal(posts.length, 2);
  const fixedBody = JSON.parse(posts[1].data);
  assert.equal(fixedBody.discountType, 'FIXED');
  assert.equal(fixedBody.discountValue, 1500000);
  assert.equal(typeof fixedBody.discountValue, 'number');
  assert.equal(fixedBody.maxDiscountAmount, null);
});

test('editing and saving without changes preserves startAt and endAt to the minute', async () => {
  await mountAdmin({ now: Date.parse('2026-12-15T12:00:00Z') });
  await click(button('Sửa', document.querySelector('tbody tr')));

  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.match(dialog.textContent, /Đang bật/);

  await submitDialog();
  const putReq = requests.find(r => r.method === 'put' && r.url === '/admin/vouchers/1');
  assert.ok(putReq);
  const body = JSON.parse(putReq.data);
  assert.equal(
    Math.floor(Date.parse(body.startAt) / 60000),
    Math.floor(Date.parse('2026-12-01T00:00:00Z') / 60000),
  );
  assert.equal(
    Math.floor(Date.parse(body.endAt) / 60000),
    Math.floor(Date.parse('2026-12-31T23:59:59Z') / 60000),
  );
});

test('invalid 24-hour time formats block submit without sending request and 4 digits auto-insert colon', async () => {
  await mountAdmin({ now: Date.parse('2026-12-15T12:00:00Z') });
  await click(button('Tạo voucher'));

  await setInputValue(formField('Mã voucher'), 'TIMECHECK');
  await setInputValue(formField('Tên chương trình'), 'Kiểm tra giờ');

  const startTimeInput = document.querySelector('dialog input[aria-label="Giờ bắt đầu"]');
  const endTimeInput = document.querySelector('dialog input[aria-label="Giờ kết thúc"]');
  assert.ok(startTimeInput);
  assert.ok(endTimeInput);

  await setInputValue(startTimeInput, '2500');
  assert.equal(startTimeInput.value, '25:00');
  await submitDialog();
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /Nhập giờ theo dạng 24 giờ, ví dụ 08:30\./);
  assert.equal(requests.filter(r => r.method === 'post').length, 0);

  await setInputValue(startTimeInput, '0830');
  assert.equal(startTimeInput.value, '08:30');
  await setInputValue(endTimeInput, '1260');
  assert.equal(endTimeInput.value, '12:60');
  await submitDialog();
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /Nhập giờ theo dạng 24 giờ, ví dụ 08:30\./);
  assert.equal(requests.filter(r => r.method === 'post').length, 0);

  await setInputValue(endTimeInput, '0930');
  assert.equal(endTimeInput.value, '09:30');
  await click(document.querySelector('dialog button[aria-label="Ngày bắt đầu"]'));
  await click(button('Xóa', document.querySelector('dialog [role="dialog"]')));
  await submitDialog();
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /Chọn ngày bắt đầu\./);
  assert.equal(requests.filter(r => r.method === 'post').length, 0);

  await click(document.querySelector('dialog button[aria-label="Ngày bắt đầu"]'));
  await click(button('Hôm nay', document.querySelector('dialog [role="dialog"]')));
  await click(document.querySelector('dialog button[aria-label="Ngày kết thúc"]'));
  await click(button('Xóa', document.querySelector('dialog [role="dialog"]')));
  await submitDialog();
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /Chọn ngày kết thúc\./);
  assert.equal(requests.filter(r => r.method === 'post').length, 0);

  await click(document.querySelector('dialog button[aria-label="Ngày kết thúc"]'));
  await click(button('Hôm nay', document.querySelector('dialog [role="dialog"]')));
  await setInputValue(endTimeInput, '0800');
  await submitDialog();
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /Thời gian kết thúc phải sau thời gian bắt đầu\./);
  assert.equal(requests.filter(r => r.method === 'post').length, 0);
});

test('pressing Escape while DatePicker calendar is open closes only the calendar, not the voucher dialog', async () => {
  await mountAdmin({ now: Date.parse('2026-12-15T12:00:00Z') });
  await click(button('Tạo voucher'));

  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);

  const dateTrigger = dialog.querySelector('button[aria-label="Ngày bắt đầu"]');
  assert.ok(dateTrigger);
  await click(dateTrigger);
  assert.ok(dialog.querySelector('[role="dialog"]'));

  await act(async () => {
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  await settle();

  assert.equal(dialog.querySelector('[role="dialog"]'), null);
  assert.equal(document.querySelector('dialog'), dialog);
  assert.equal(dialog.open, true);
  assert.equal(document.activeElement, dateTrigger);

  await click(dateTrigger);
  assert.ok(dialog.querySelector('[role="dialog"]'));
  const cancelEvent = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    dialog.dispatchEvent(cancelEvent);
  });
  assert.equal(cancelEvent.defaultPrevented, true);
  assert.equal(document.querySelector('dialog'), dialog);
  assert.equal(dialog.open, true);
});

test('selecting a category via Combobox sends the matching numeric category id', async () => {
  await mountAdmin({ now: Date.parse('2026-12-15T12:00:00Z') });
  await click(button('Tạo voucher'));

  const dialog = document.querySelector('dialog');
  await setInputValue(formField('Mã voucher'), 'CAT2026');
  await setInputValue(formField('Tên chương trình'), 'Giảm phụ kiện');

  const categoryTrigger = comboboxTrigger('Danh mục áp dụng', dialog);
  await click(categoryTrigger);
  const searchInput = dialog.querySelector('input[placeholder="Tìm..."]');
  assert.ok(searchInput);
  await setInputValue(searchInput, 'phu kien');
  const option = [...dialog.querySelectorAll('[role="option"]')]
    .find(el => el.textContent.trim() === 'Phụ kiện');
  assert.ok(option);
  await click(option);
  assert.equal(categoryTrigger.textContent.trim(), 'Phụ kiện');

  await submitDialog();
  const postReq = requests.find(r => r.method === 'post' && r.url === '/admin/vouchers');
  assert.ok(postReq);
  const body = JSON.parse(postReq.data);
  assert.equal(body.applicableCategoryId, 2);
});

test('switching discount type via Combobox updates discount value label and max discount field', async () => {
  await mountAdmin({ now: Date.parse('2026-12-15T12:00:00Z') });
  await click(button('Tạo voucher'));

  const dialog = document.querySelector('dialog');
  assert.ok(formField('Giá trị giảm (%)'));
  assert.ok(formField('Giảm tối đa (VNĐ)'));

  await selectComboboxOption('Loại giảm giá', 'Số tiền cố định (VNĐ)', dialog);
  assert.ok(formField('Giá trị giảm (VNĐ)'));
  assert.equal(formField('Giá trị giảm (%)'), undefined);
  assert.equal(formField('Giảm tối đa (VNĐ)'), undefined);

  await selectComboboxOption('Loại giảm giá', 'Phần trăm (%)', dialog);
  assert.ok(formField('Giá trị giảm (%)'));
  assert.ok(formField('Giảm tối đa (VNĐ)'));
});

test('filtering voucher status via Combobox sends the expected active query parameter', async () => {
  await mountAdmin({ now: Date.parse('2026-12-15T12:00:00Z') });
  assert.equal(document.querySelectorAll('tbody tr').length, 2);

  await selectComboboxOption('Trạng thái', 'Đang bật');
  let listRequests = requests.filter(r => r.method === 'get' && r.url === '/admin/vouchers');
  assert.equal(listRequests.at(-1).params.active, true);
  assert.equal(document.querySelectorAll('tbody tr').length, 1);

  await selectComboboxOption('Trạng thái', 'Đã tắt');
  listRequests = requests.filter(r => r.method === 'get' && r.url === '/admin/vouchers');
  assert.equal(listRequests.at(-1).params.active, false);
  assert.equal(document.querySelectorAll('tbody tr').length, 1);

  await selectComboboxOption('Trạng thái', 'Tất cả trạng thái');
  listRequests = requests.filter(r => r.method === 'get' && r.url === '/admin/vouchers');
  assert.equal(listRequests.at(-1).params.active, undefined);
  assert.equal(document.querySelectorAll('tbody tr').length, 2);
});

test('pressing Escape while a Combobox listbox is open closes only the listbox, not the voucher dialog', async () => {
  await mountAdmin({ now: Date.parse('2026-12-15T12:00:00Z') });
  await click(button('Tạo voucher'));

  const dialog = document.querySelector('dialog');
  const categoryTrigger = comboboxTrigger('Danh mục áp dụng', dialog);
  await click(categoryTrigger);
  assert.ok(dialog.querySelector('[role="listbox"]'));

  await act(async () => {
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  await settle();

  assert.equal(dialog.querySelector('[role="listbox"]'), null);
  assert.equal(document.querySelector('dialog'), dialog);
  assert.equal(dialog.open, true);
  assert.equal(document.activeElement, categoryTrigger);
});

test('filtering voucher discount type via Combobox sends discountType query parameter', async () => {
  vouchers = [
    sampleVoucher(1, 'PCT10', true),
    { ...sampleVoucher(2, 'FIX200K', true), discountType: 'FIXED', discountValue: 200000, maxDiscountAmount: null },
  ];
  await mountAdmin({ now: Date.parse('2026-12-15T12:00:00Z') });
  assert.equal(document.querySelectorAll('tbody tr').length, 2);

  await selectComboboxOption('Loại giảm giá', 'Phần trăm (%)');
  let listRequests = requests.filter(r => r.method === 'get' && r.url === '/admin/vouchers');
  assert.equal(listRequests.at(-1).params.discountType, 'PERCENT');
  assert.equal(listRequests.at(-1).params.page, 0);
  assert.equal(document.querySelectorAll('tbody tr').length, 1);

  await selectComboboxOption('Loại giảm giá', 'Số tiền cố định (VNĐ)');
  listRequests = requests.filter(r => r.method === 'get' && r.url === '/admin/vouchers');
  assert.equal(listRequests.at(-1).params.discountType, 'FIXED');
  assert.equal(listRequests.at(-1).params.page, 0);
  assert.equal(document.querySelectorAll('tbody tr').length, 1);

  await selectComboboxOption('Loại giảm giá', 'Tất cả loại giảm');
  listRequests = requests.filter(r => r.method === 'get' && r.url === '/admin/vouchers');
  assert.equal(listRequests.at(-1).params.discountType, undefined);
  assert.equal(document.querySelectorAll('tbody tr').length, 2);
});

test('voucher dialog Escape guard persists across microtasks and allows closing on subsequent cancel', async () => {
  await mountAdmin({ now: Date.parse('2026-12-15T12:00:00Z') });
  await click(button('Tạo voucher'));

  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);

  const categoryTrigger = comboboxTrigger('Danh mục áp dụng', dialog);
  await click(categoryTrigger);
  assert.ok(dialog.querySelector('[role="listbox"]'));

  const delayedComboboxCancel = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await Promise.resolve();
    dialog.dispatchEvent(delayedComboboxCancel);
  });
  assert.equal(delayedComboboxCancel.defaultPrevented, true);
  assert.equal(dialog.querySelector('[role="listbox"]'), null);
  assert.equal(dialog.open, true);
  assert.equal(document.querySelector('dialog'), dialog);

  await settle();

  const dateTrigger = dialog.querySelector('button[aria-label="Ngày bắt đầu"]');
  await click(dateTrigger);
  assert.ok(dialog.querySelector('[role="dialog"]'));

  const delayedDateCancel = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await Promise.resolve();
    dialog.dispatchEvent(delayedDateCancel);
  });
  assert.equal(delayedDateCancel.defaultPrevented, true);
  assert.equal(dialog.querySelector('[role="dialog"]'), null);
  assert.equal(dialog.open, true);
  assert.equal(document.querySelector('dialog'), dialog);

  await settle();

  const closeCancel = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    dialog.dispatchEvent(closeCancel);
  });
  await settle();
  assert.equal(document.querySelector('dialog'), null);
});
