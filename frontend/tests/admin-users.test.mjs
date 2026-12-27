import assert from 'node:assert/strict';
import { after, before, beforeEach, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let server, api, AdminUsers, ToastViewport, clearToasts, AuthContext, functions, root, client, dom;
let requests, users, failUpdate, realPagination;
const account = (id, role, status = 'ACTIVE') => ({
  id, role, status, clerkUserId: `user_${id}`, fullName: `Người dùng ${id}`,
  email: `${id}@example.com`, phone: null, createdAt: '2026-12-04T00:00:00Z', updatedAt: '2026-12-04T00:00:00Z', clerkDeletedAt: null,
});
const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 35)); }); };
const button = (label, scope = document) => [...scope.querySelectorAll('button')].find(el => el.textContent === label);
const click = async el => { assert.ok(el); await act(async () => { el.click(); }); await settle(); };
const comboboxByLabel = (labelText, scope = document) =>
  [...scope.querySelectorAll('button[role="combobox"]')].find(btn => {
    const labelledBy = btn.getAttribute('aria-labelledby');
    const labelEl = labelledBy ? document.getElementById(labelledBy) : null;
    return labelEl?.textContent.trim().startsWith(labelText);
  });
const comboboxByAriaLabel = (ariaLabel, scope = document) =>
  scope.querySelector(`button[role="combobox"][aria-label="${ariaLabel}"]`);
const openComboboxOptions = async trigger => {
  assert.ok(trigger);
  await click(trigger);
  const listboxId = trigger.getAttribute('aria-controls');
  const listbox = listboxId ? document.getElementById(listboxId) : null;
  assert.ok(listbox);
  return [...listbox.querySelectorAll('[role="option"]')];
};
const selectComboboxOption = async (trigger, optionLabel) => {
  const options = await openComboboxOptions(trigger);
  const option = options.find(el => el.textContent.trim() === optionLabel);
  assert.ok(option, `Option "${optionLabel}" not found`);
  await click(option);
};
const waitFor = async predicate => {
  for (let attempt = 0; attempt < 50 && !predicate(); attempt++) await settle();
  assert.ok(predicate(), 'Expected UI state was not reached');
};

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/admin/users' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no native modal implementation; exercise the component's lifecycle.
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
    envDir: false, server: { middlewareMode: true } });
  ({ AdminUsers } = await server.ssrLoadModule('/src/pages/AdminUsers.tsx'));
  ({ ToastViewport } = await server.ssrLoadModule('/src/components/ToastViewport.tsx'));
  ({ clearToasts } = await server.ssrLoadModule('/src/lib/toast.ts'));
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  functions = await server.ssrLoadModule('/src/lib/adminUsers.ts');
});

beforeEach(() => {
  requests = []; users = [account(1, 'ADMIN'), account(2, 'CUSTOMER')]; failUpdate = false; realPagination = false;
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  root = createRoot(document.getElementById('root'));
  api.defaults.adapter = async config => {
    requests.push(config);
    assert.equal(config.headers.get('Authorization'), 'Bearer current-token');
    let data;
    if (config.method === 'patch') {
      if (failUpdate) throw { isAxiosError: true, config, response: { status: 409, data: { error: { code: 'USER_LAST_ADMIN_REQUIRED' } } } };
      const id = Number(config.url.split('/')[3]);
      const body = JSON.parse(config.data);
      users = users.map(user => user.id === id ? { ...user, ...body } : user);
      data = users.find(user => user.id === id);
    } else {
      if (users[0]?.id === 1 && users[0].role !== 'ADMIN') throw { isAxiosError: true, config, response: { status: 403 } };
      const filtered = users.filter(user => (!config.params.status || user.status === config.params.status) && (!config.params.role || user.role === config.params.role));
      data = realPagination ? { items: filtered.slice(config.params.page * 20, (config.params.page + 1) * 20), page: config.params.page, size: 20,
        totalElements: filtered.length, totalPages: Math.ceil(filtered.length / 20) } :
        { items: users, page: config.params.page, size: 20, totalElements: 2, totalPages: 2 };
    }
    return { config, data: { success: true, data }, status: 200, statusText: 'OK', headers: {} };
  };
});

afterEach(async () => {
  await act(async () => root.unmount()); clearToasts(); client.clear();
});
after(async () => { await server?.close(); dom?.window.close(); });

async function mount() {
  await act(async () => root.render(h(QueryClientProvider, { client },
    h(AuthContext.Provider, { value: { currentUserId: 1, isAdmin: true, getToken: async () => 'current-token' } },
      h(MemoryRouter, null, h(AdminUsers), h(ToastViewport))))));
  await settle();
}

test('loads accounts and prevents self-lock in the UI', async () => {
  await mount();
  assert.match(document.body.textContent, /Quản lý tài khoản/);
  assert.equal(document.querySelectorAll('tbody tr').length, 2);
  const selfRow = document.querySelector('tbody tr');
  assert.match(selfRow.textContent, /Tài khoản của bạn/);
  const selfLockBtn = button('Khóa', selfRow);
  assert.equal(selfLockBtn.disabled, true);
  assert.equal(selfLockBtn.getAttribute('title'), 'Bạn không thể tự khóa tài khoản');
});

test('changing role shows Vietnamese labels, sends STAFF code, supports cancellation, then refreshes the list', async () => {
  await mount();
  const roleTrigger = comboboxByAriaLabel('Vai trò của 2@example.com');
  assert.ok(roleTrigger);
  assert.equal(roleTrigger.textContent.trim(), 'Khách hàng');
  const roleOptions = await openComboboxOptions(roleTrigger);
  assert.deepEqual(
    roleOptions.map(option => option.textContent.trim()),
    ['Khách hàng', 'Nhân viên', 'Quản trị viên'],
  );
  await click(roleOptions[1]);
  const dialog = document.querySelector('dialog');
  assert.equal(dialog.open, true);
  assert.match(dialog.textContent, /Đổi vai trò\?/);
  assert.match(dialog.textContent, /Người dùng 2 \(2@example\.com\) sẽ chuyển từ Khách hàng sang Nhân viên\./);
  assert.match(button('Đổi vai trò', dialog).className, /\bbg-zinc-950\b/);
  assert.equal(requests.filter(r => r.method === 'patch').length, 0);
  await click(button('Hủy', dialog));
  assert.equal(document.querySelector('dialog'), null);
  assert.equal(roleTrigger.textContent.trim(), 'Khách hàng');
  await selectComboboxOption(roleTrigger, 'Nhân viên');
  await click(button('Đổi vai trò', document.querySelector('dialog')));
  const patchRequests = requests.filter(r => r.method === 'patch');
  assert.equal(patchRequests.length, 1);
  assert.deepEqual(JSON.parse(patchRequests[0].data), { role: 'STAFF' });
  assert.equal(users[1].role, 'STAFF');
  assert.equal(document.querySelector('dialog'), null);
  assert.match(document.body.textContent, /Đã đổi vai trò của Người dùng 2 thành Nhân viên\./);
});

test('promoting another user to ADMIN shows full-access warning and submits ADMIN code', async () => {
  await mount();
  const roleTrigger = comboboxByAriaLabel('Vai trò của 2@example.com');
  await selectComboboxOption(roleTrigger, 'Quản trị viên');
  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  assert.match(dialog.textContent, /Người dùng 2 \(2@example\.com\) sẽ chuyển từ Khách hàng sang Quản trị viên\./);
  assert.match(dialog.textContent, /Người này sẽ có toàn quyền quản trị cửa hàng\./);
  const confirmBtn = button('Đổi vai trò', dialog);
  assert.match(confirmBtn.className, /\bbg-zinc-950\b/);
  await click(confirmBtn);
  assert.equal(users[1].role, 'ADMIN');
  assert.match(document.body.textContent, /Đã đổi vai trò của Người dùng 2 thành Quản trị viên\./);
});

test('lock and unlock submit the intended status only after confirmation', async () => {
  await mount();
  await click(button('Khóa', document.querySelectorAll('tbody tr')[1]));
  const lockDialog = document.querySelector('dialog');
  assert.ok(lockDialog);
  assert.match(lockDialog.textContent, /Khóa tài khoản\?/);
  assert.match(lockDialog.textContent, /Người dùng 2 \(2@example\.com\) sẽ không mua hàng, đánh giá hay quản trị được cho tới khi được mở khóa\./);
  assert.match(button('Khóa tài khoản', lockDialog).className, /\bborder-red-600\b/);
  await click(button('Khóa tài khoản', lockDialog));
  assert.equal(users[1].status, 'LOCKED');
  assert.match(document.body.textContent, /Đã khóa tài khoản Người dùng 2\./);
  await click(button('Mở khóa', document.querySelectorAll('tbody tr')[1]));
  const unlockDialog = document.querySelector('dialog');
  assert.ok(unlockDialog);
  assert.match(unlockDialog.textContent, /Mở khóa tài khoản\?/);
  assert.match(unlockDialog.textContent, /Người dùng 2 \(2@example\.com\) sẽ dùng lại được tài khoản\./);
  assert.match(button('Mở khóa', unlockDialog).className, /\bbg-zinc-950\b/);
  await click(button('Mở khóa', unlockDialog));
  assert.equal(users[1].status, 'ACTIVE');
  assert.match(document.body.textContent, /Đã mở khóa tài khoản Người dùng 2\./);
});

test('last-admin conflict stays visible in the confirmation dialog', async () => {
  failUpdate = true;
  await mount();
  const roleTrigger = comboboxByAriaLabel('Vai trò của 1@example.com');
  await selectComboboxOption(roleTrigger, 'Khách hàng');
  const dialog = document.querySelector('dialog');
  assert.match(dialog.textContent, /Người dùng 1 \(1@example\.com\) sẽ chuyển từ Quản trị viên sang Khách hàng\./);
  assert.match(dialog.textContent, /Bạn sẽ mất quyền truy cập khu vực quản trị ngay sau đó\./);
  const confirmBtn = button('Đổi vai trò', dialog);
  assert.match(confirmBtn.className, /\bborder-red-600\b/);
  await click(confirmBtn);
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /ít nhất một Admin/);
  assert.equal(users[0].role, 'ADMIN');
});

test('filter and pagination pass the selected values to the API', async () => {
  await mount();
  const roleFilter = comboboxByLabel('Vai trò', document.querySelector('form'));
  const filterOptions = await openComboboxOptions(roleFilter);
  assert.deepEqual(
    filterOptions.map(option => option.textContent.trim()),
    ['Tất cả vai trò', 'Khách hàng', 'Nhân viên', 'Quản trị viên'],
  );
  await click(filterOptions[2]);
  assert.equal(requests.at(-1).params.role, 'STAFF');
  assert.equal(requests.at(-1).params.page, 0);
  await click(button('Trang sau'));
  assert.equal(requests.at(-1).params.page, 1);
});

test('missing token prevents any administrative request', async () => {
  await assert.rejects(functions.listAccounts(async () => null, { query: '', role: '', status: '', page: 0 }));
  await assert.rejects(functions.changeAccount(async () => null, { user: users[1], role: 'ADMIN' }));
  assert.equal(requests.length, 0);
});

test('self-demotion refreshes identity without making a forbidden list request', async () => {
  client.setQueryDefaults(['current-user'], { gcTime: Infinity });
  client.setQueryData(['current-user', 'test-session'], { role: 'ADMIN' });
  await mount();
  const before = requests.filter(request => request.method === 'get').length;
  const roleTrigger = comboboxByAriaLabel('Vai trò của 1@example.com');
  await selectComboboxOption(roleTrigger, 'Nhân viên');
  const dialog = document.querySelector('dialog');
  assert.match(dialog.textContent, /Bạn sẽ mất quyền truy cập khu vực quản trị ngay sau đó\./);
  await click(button('Đổi vai trò', dialog));
  await waitFor(() => document.body.textContent.includes('Đang cập nhật quyền truy cập'));
  assert.equal(users[0].role, 'STAFF');
  assert.equal(requests.filter(request => request.method === 'get').length, before);
  assert.equal(document.querySelector('[role="alert"]'), null);
  assert.equal(client.getQueryState(['current-user', 'test-session']).isInvalidated, true);
});

test('locking last matching user on final page returns to the previous valid page', async () => {
  realPagination = true;
  users = Array.from({ length: 21 }, (_, i) => account(i + 1, i === 0 ? 'ADMIN' : 'CUSTOMER'));
  await mount();
  const statusFilter = comboboxByLabel('Trạng thái', document.querySelector('form'));
  await selectComboboxOption(statusFilter, 'Hoạt động');
  await click(button('Trang sau'));
  await waitFor(() => document.querySelectorAll('tbody tr').length === 1);
  await click(button('Khóa', document.querySelector('tbody')));
  await click(button('Khóa tài khoản', document.querySelector('dialog')));
  await waitFor(() => document.body.textContent.includes('Trang 1 / 1'));
  assert.equal(document.querySelectorAll('tbody tr').length, 20);
  assert.equal(requests.filter(request => request.method === 'get').at(-1).params.page, 0);
  assert.doesNotMatch(document.body.textContent, /Trang 2 \/ 1|Không tìm thấy tài khoản/);
});

test('an empty result after refresh resets an out-of-range page to zero', async () => {
  realPagination = true;
  users = Array.from({ length: 21 }, (_, i) => account(i + 1, i === 0 ? 'ADMIN' : 'CUSTOMER'));
  await mount(); await click(button('Trang sau'));
  users = [];
  await click(button('Tải lại'));
  await waitFor(() => document.body.textContent.includes('Không tìm thấy tài khoản') && document.body.textContent.includes('Trang 1 / 1'));
  assert.equal(requests.filter(request => request.method === 'get').at(-1).params.page, 0);
});

test('Clerk-deleted identities show a distinct label and disable role/unlock controls', async () => {
  users[1] = { ...users[1], status: 'LOCKED', clerkDeletedAt: '2026-12-04T00:00:00Z' };
  await mount();
  const deletedRow = document.querySelectorAll('tbody tr')[1];
  assert.match(deletedRow.textContent, /Đã xóa/);
  assert.doesNotMatch(deletedRow.textContent, /Clerk/);
  assert.equal(document.querySelector('[aria-label="Vai trò của 2@example.com"]').disabled, true);
  const unlockBtn = button('Mở khóa', deletedRow);
  assert.equal(unlockBtn.disabled, true);
  assert.equal(unlockBtn.getAttribute('title'), 'Tài khoản đã bị xóa');
});
