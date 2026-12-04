import assert from 'node:assert/strict';
import { after, before, beforeEach, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let server, api, AdminUsers, AuthContext, functions, root, client, dom;
let requests, users, failUpdate;
const account = (id, role, status = 'ACTIVE') => ({
  id, role, status, clerkUserId: `user_${id}`, fullName: `Người dùng ${id}`,
  email: `${id}@example.com`, phone: null, createdAt: '2026-12-04T00:00:00Z', updatedAt: '2026-12-04T00:00:00Z',
});
const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 35)); }); };
const button = (label, scope = document) => [...scope.querySelectorAll('button')].find(el => el.textContent === label);
const click = async el => { assert.ok(el); await act(async () => { el.click(); }); await settle(); };

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/admin/users' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no native modal implementation; exercise the component's lifecycle.
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
    envDir: false, server: { middlewareMode: true } });
  ({ AdminUsers } = await server.ssrLoadModule('/src/pages/AdminUsers.tsx'));
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  functions = await server.ssrLoadModule('/src/lib/adminUsers.ts');
});

beforeEach(() => {
  requests = []; users = [account(1, 'ADMIN'), account(2, 'CUSTOMER')]; failUpdate = false;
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
      data = { items: users, page: config.params.page, size: 20, totalElements: 2, totalPages: 2 };
    }
    return { config, data: { success: true, data }, status: 200, statusText: 'OK', headers: {} };
  };
});

afterEach(async () => {
  await act(async () => root.unmount()); client.clear();
});
after(async () => { await server?.close(); dom?.window.close(); });

async function mount() {
  await act(async () => root.render(h(QueryClientProvider, { client },
    h(AuthContext.Provider, { value: { currentUserId: 1, isAdmin: true, getToken: async () => 'current-token' } }, h(AdminUsers)))));
  await settle();
}

test('loads accounts and prevents self-lock in the UI', async () => {
  await mount();
  assert.match(document.body.textContent, /Quản lý tài khoản/);
  assert.equal(document.querySelectorAll('tbody tr').length, 2);
  assert.equal(button('Khóa', document.querySelector('tbody tr')).disabled, true);
});

test('changing role requires confirmation, supports cancellation, then refreshes the list', async () => {
  await mount();
  const select = document.querySelector('[aria-label="Vai trò của 2@example.com"]');
  await act(async () => { select.value = 'STAFF'; select.dispatchEvent(new window.Event('change', { bubbles: true })); });
  assert.equal(document.querySelector('dialog').open, true);
  assert.equal(requests.filter(r => r.method === 'patch').length, 0);
  await click(button('Hủy'));
  assert.equal(document.querySelector('dialog'), null);
  await act(async () => { select.value = 'STAFF'; select.dispatchEvent(new window.Event('change', { bubbles: true })); });
  await click(button('Xác nhận'));
  assert.equal(requests.filter(r => r.method === 'patch').length, 1);
  assert.equal(users[1].role, 'STAFF');
  assert.equal(document.querySelector('dialog'), null);
  assert.match(document.body.textContent, /Đã cập nhật tài khoản thành công/);
});

test('lock and unlock submit the intended status only after confirmation', async () => {
  await mount();
  await click(button('Khóa', document.querySelectorAll('tbody tr')[1]));
  await click(button('Xác nhận'));
  assert.equal(users[1].status, 'LOCKED');
  await click(button('Mở khóa'));
  await click(button('Xác nhận'));
  assert.equal(users[1].status, 'ACTIVE');
});

test('last-admin conflict stays visible in the confirmation dialog', async () => {
  failUpdate = true;
  await mount();
  const select = document.querySelector('[aria-label="Vai trò của 1@example.com"]');
  await act(async () => { select.value = 'CUSTOMER'; select.dispatchEvent(new window.Event('change', { bubbles: true })); });
  assert.match(document.querySelector('dialog').textContent, /Bạn sẽ mất quyền/);
  await click(button('Xác nhận'));
  assert.match(document.querySelector('dialog [role="alert"]').textContent, /ít nhất một Admin/);
  assert.equal(users[0].role, 'ADMIN');
});

test('filter and pagination pass the selected values to the API', async () => {
  await mount();
  const roleFilter = document.querySelectorAll('form select')[0];
  await act(async () => { roleFilter.value = 'STAFF'; roleFilter.dispatchEvent(new window.Event('change', { bubbles: true })); });
  await settle();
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
