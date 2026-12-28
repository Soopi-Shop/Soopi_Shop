import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h, act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

let server, api, userProfile, AccountProfile, ToastViewport, clearToasts, AuthContext, createRoot, root, requests;

before(async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  for (const key of ['HTMLElement', 'Element', 'Node', 'Event', 'MouseEvent', 'HTMLInputElement']) {
    globalThis[key] = dom.window[key];
  }
  ({ createRoot } = await import('react-dom/client'));

  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  userProfile = await server.ssrLoadModule('/src/lib/userProfile.ts');
  ({ AccountProfile } = await server.ssrLoadModule('/src/pages/AccountProfile.tsx'));
  ({ ToastViewport } = await server.ssrLoadModule('/src/components/ToastViewport.tsx'));
  ({ clearToasts } = await server.ssrLoadModule('/src/lib/toast.ts'));
  ({ AuthContext } = await server.ssrLoadModule('/src/hooks/useAuthContext.ts'));
});

after(async () => {
  if (root) await act(async () => { root.unmount(); });
  await server?.close();
});

afterEach(async () => {
  if (root) {
    await act(async () => { root.unmount(); });
    root = null;
  }
  clearToasts();
});

beforeEach(async () => {
  clearToasts();
  document.getElementById('root').innerHTML = '';
  requests = [];
  api.defaults.adapter = async config => {
    requests.push(config);
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
  };
});

async function mount(element) {
  root = createRoot(document.getElementById('root'));
  await act(async () => { root.render(element); });
}

const flush = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });

function setInputValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, value);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function authValue(overrides = {}) {
  return {
    isConfigured: true,
    isLoaded: true,
    isSignedIn: true,
    isAdmin: false,
    isStaffOrAdmin: false,
    role: 'CUSTOMER',
    currentUserId: 10,
    profileError: null,
    getToken: async () => 'customer-jwt',
    ...overrides,
  };
}

test('validateProfileForm and validateAddressForm enforce Vietnamese phone and required fields', () => {
  assert.equal(userProfile.validateProfileForm({ fullName: 'Nguyễn Văn A', phone: '090 123-4567' }), null);
  assert.equal(userProfile.validateProfileForm({ fullName: 'Nguyễn Văn A', phone: '+84901234567' }), null);
  assert.equal(userProfile.validateProfileForm({ fullName: 'Nguyễn Văn A', phone: '' }), null);
  assert.equal(userProfile.validateProfileForm({ fullName: 'Nguyễn Văn A', phone: '+14155552671' }, '+14155552671'), null);
  assert.match(userProfile.validateProfileForm({ fullName: '   ', phone: '' }), /Họ và tên/);
  assert.match(userProfile.validateProfileForm({ fullName: 'Nguyễn Văn A', phone: '12345' }), /Số điện thoại/);

  const validAddress = {
    recipientName: 'Nguyễn Văn A',
    recipientPhone: '0987654321',
    province: 'TP.HCM',
    district: 'Thủ Đức',
    ward: 'Linh Trung',
    streetAddress: '123 Võ Văn Ngân',
    isDefault: true,
  };
  assert.equal(userProfile.validateAddressForm(validAddress), null);
  assert.match(userProfile.validateAddressForm({ ...validAddress, recipientPhone: '0123' }), /Số điện thoại/);
  assert.match(userProfile.validateAddressForm({ ...validAddress, streetAddress: '  ' }), /Địa chỉ cụ thể/);
});

test('AccountProfile prompts guest to sign in without making API requests', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await mount(
    h(QueryClientProvider, { client },
      h(AuthContext.Provider, { value: authValue({ isSignedIn: false, role: undefined, currentUserId: null }) },
        h(MemoryRouter, null, h(AccountProfile)))),
  );
  assert.match(document.getElementById('root').textContent, /Vui lòng đăng nhập/);
  assert.equal(requests.length, 0);
});

test('AccountProfile loads profile & addresses, validates client-side, updates profile, creates/sets default/deletes address', async () => {
  let profile = {
    id: 10, clerkUserId: 'user_10', fullName: 'Nguyễn Văn A', email: 'a@soopi.vn',
    phone: '0901234567', role: 'CUSTOMER', status: 'ACTIVE',
  };
  let addresses = [
    {
      id: 1, recipientName: 'Nguyễn Văn A', recipientPhone: '0901234567',
      province: 'TP.HCM', district: 'Thủ Đức', ward: 'Linh Trung',
      streetAddress: '123 Võ Văn Ngân', isDefault: true,
    },
  ];

  api.defaults.adapter = async config => {
    requests.push(config);
    if (config.method === 'get' && config.url === '/users/me') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: profile } };
    }
    if (config.method === 'patch' && config.url === '/users/me') {
      const body = JSON.parse(config.data);
      profile = { ...profile, fullName: body.fullName, phone: body.phone };
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: profile } };
    }
    if (config.method === 'get' && config.url === '/users/me/addresses') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: addresses } };
    }
    if (config.method === 'post' && config.url === '/users/me/addresses') {
      const body = JSON.parse(config.data);
      const created = { id: 2, ...body };
      if (created.isDefault) addresses = addresses.map(a => ({ ...a, isDefault: false }));
      addresses = [created, ...addresses];
      return { config, status: 201, statusText: 'Created', headers: {}, data: { success: true, data: created } };
    }
    if (config.method === 'patch' && config.url === '/users/me/addresses/2/default') {
      addresses = addresses.map(a => ({ ...a, isDefault: a.id === 2 }));
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: addresses.find(a => a.id === 2) } };
    }
    if (config.method === 'delete' && config.url === '/users/me/addresses/2') {
      addresses = addresses.filter(a => a.id !== 2);
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: null } };
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
  };

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await mount(
    h(QueryClientProvider, { client },
      h(AuthContext.Provider, { value: authValue() },
        h(MemoryRouter, null, h(AccountProfile), h(ToastViewport)))),
  );
  await flush();

  const rootEl = document.getElementById('root');
  assert.match(rootEl.textContent, /123 Võ Văn Ngân/);
  assert.match(rootEl.textContent, /Mặc định/);

  // Invalid phone blocked before calling API
  const phoneInput = rootEl.querySelector('input[aria-label="Số điện thoại"]');
  const profileForm = phoneInput.closest('form');
  await act(async () => { setInputValue(phoneInput, '1234'); });
  await act(async () => {
    profileForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  assert.match(rootEl.querySelector('[role="alert"]').textContent, /Số điện thoại không hợp lệ/);
  assert.equal(requests.some(r => r.method === 'patch' && r.url === '/users/me'), false);

  // Valid profile update sends normalized phone
  const nameInput = rootEl.querySelector('input[aria-label="Họ và tên"]');
  await act(async () => {
    setInputValue(nameInput, 'Trần Văn B');
    setInputValue(phoneInput, '098 765-4321');
  });
  await act(async () => {
    profileForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush();
  const patchReq = requests.find(r => r.method === 'patch' && r.url === '/users/me');
  assert.ok(patchReq);
  assert.deepEqual(JSON.parse(patchReq.data), { fullName: 'Trần Văn B', phone: '0987654321' });
  assert.match(rootEl.textContent, /Đã cập nhật hồ sơ cá nhân/);

  // Create second address (not default)
  const addBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent.includes('Thêm địa chỉ mới'));
  await act(async () => { addBtn.click(); });
  await act(async () => {
    setInputValue(rootEl.querySelector('input[aria-label="Người nhận"]'), 'Văn phòng');
    setInputValue(rootEl.querySelector('input[aria-label="Số điện thoại người nhận"]'), '0912345678');
    setInputValue(rootEl.querySelector('input[aria-label="Tỉnh / Thành phố"]'), 'TP.HCM');
    setInputValue(rootEl.querySelector('input[aria-label="Quận / Huyện"]'), 'Quận 1');
    setInputValue(rootEl.querySelector('input[aria-label="Phường / Xã"]'), 'Bến Nghé');
    setInputValue(rootEl.querySelector('input[aria-label="Địa chỉ cụ thể"]'), '2 Lê Lợi');
  });
  const addrForm = rootEl.querySelector('form[aria-label="Thêm địa chỉ mới"]');
  await act(async () => {
    addrForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush();
  assert.match(rootEl.textContent, /2 Lê Lợi/);

  // Set second address as default
  const setDefaultBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent.includes('Đặt mặc định'));
  await act(async () => { setDefaultBtn.click(); });
  await flush();
  assert.ok(requests.some(r => r.method === 'patch' && r.url === '/users/me/addresses/2/default'));

  // Delete second address with confirmation
  const deleteButtons = [...rootEl.querySelectorAll('button')].filter(b => b.textContent === 'Xóa');
  await act(async () => { deleteButtons[0].click(); });
  const confirmBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent === 'Xác nhận xóa');
  await act(async () => { confirmBtn.click(); });
  await flush();
  assert.ok(requests.some(r => r.method === 'delete' && r.url === '/users/me/addresses/2'));
  assert.doesNotMatch(rootEl.textContent, /2 Lê Lợi/);
});

test('AccountProfile hides customer address book for Staff/Admin accounts', async () => {
  api.defaults.adapter = async config => {
    requests.push(config);
    return {
      config, status: 200, statusText: 'OK', headers: {},
      data: {
        success: true,
        data: { id: 2, clerkUserId: 'admin_2', fullName: 'Admin', email: 'admin@soopi.vn', phone: null, role: 'ADMIN', status: 'ACTIVE' },
      },
    };
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await mount(
    h(QueryClientProvider, { client },
      h(AuthContext.Provider, { value: authValue({ role: 'ADMIN', isAdmin: true, isStaffOrAdmin: true, currentUserId: 2 }) },
        h(MemoryRouter, null, h(AccountProfile)))),
  );
  await flush();
  assert.match(document.getElementById('root').textContent, /chỉ áp dụng cho tài khoản khách hàng/);
  assert.equal(requests.some(r => r.url === '/users/me/addresses'), false);
});

test('AccountProfile disables default checkbox for first address and closes edit form if edited address is deleted', async () => {
  const profile = {
    id: 10, clerkUserId: 'user_10', fullName: 'Nguyễn Văn A', email: 'a@soopi.vn',
    phone: '0901234567', role: 'CUSTOMER', status: 'ACTIVE',
  };
  let addresses = [];

  api.defaults.adapter = async config => {
    requests.push(config);
    if (config.method === 'get' && config.url === '/users/me') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: profile } };
    }
    if (config.method === 'get' && config.url === '/users/me/addresses') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: addresses } };
    }
    if (config.method === 'post' && config.url === '/users/me/addresses') {
      const body = JSON.parse(config.data);
      const created = { id: 1, ...body };
      addresses = [created];
      return { config, status: 201, statusText: 'Created', headers: {}, data: { success: true, data: created } };
    }
    if (config.method === 'delete' && config.url === '/users/me/addresses/1') {
      addresses = [];
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: null } };
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
  };

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await mount(
    h(QueryClientProvider, { client },
      h(AuthContext.Provider, { value: authValue() },
        h(MemoryRouter, null, h(AccountProfile), h(ToastViewport)))),
  );
  await flush();

  const rootEl = document.getElementById('root');
  const addBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent.includes('Thêm địa chỉ mới'));
  await act(async () => { addBtn.click(); });
  const defaultCheckbox = rootEl.querySelector('input[type="checkbox"]');
  assert.equal(defaultCheckbox.checked, true);
  assert.equal(defaultCheckbox.disabled, true);
  assert.match(rootEl.textContent, /Địa chỉ đầu tiên sẽ tự động được đặt làm địa chỉ mặc định/);

  // Create first address
  await act(async () => {
    setInputValue(rootEl.querySelector('input[aria-label="Tỉnh / Thành phố"]'), 'TP.HCM');
    setInputValue(rootEl.querySelector('input[aria-label="Quận / Huyện"]'), 'Thủ Đức');
    setInputValue(rootEl.querySelector('input[aria-label="Phường / Xã"]'), 'Linh Trung');
    setInputValue(rootEl.querySelector('input[aria-label="Địa chỉ cụ thể"]'), '1 Võ Văn Ngân');
  });
  await act(async () => {
    rootEl.querySelector('form[aria-label="Thêm địa chỉ mới"]').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush();

  // Open edit form for address #1, then delete address #1 -> edit form must close
  const editBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent === 'Chỉnh sửa');
  await act(async () => { editBtn.click(); });
  assert.ok(rootEl.querySelector('form[aria-label="Chỉnh sửa địa chỉ"]'));

  const deleteBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent === 'Xóa');
  await act(async () => { deleteBtn.click(); });
  const confirmBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent === 'Xác nhận xóa');
  await act(async () => { confirmBtn.click(); });
  await flush();
  assert.equal(rootEl.querySelector('form[aria-label="Chỉnh sửa địa chỉ"]'), null);
});

test('AccountProfile shows setDefault and delete errors inline above address list without error toast and clears on retry or another address action', async () => {
  clearToasts();
  const profile = {
    id: 10, clerkUserId: 'user_10', fullName: 'Nguyễn Văn A', email: 'a@soopi.vn',
    phone: '0901234567', role: 'CUSTOMER', status: 'ACTIVE',
  };
  let addresses = [
    {
      id: 1, recipientName: 'Nguyễn Văn A', recipientPhone: '0901234567',
      province: 'TP.HCM', district: 'Thủ Đức', ward: 'Linh Trung',
      streetAddress: '123 Võ Văn Ngân', isDefault: true,
    },
    {
      id: 2, recipientName: 'Văn phòng', recipientPhone: '0912345678',
      province: 'TP.HCM', district: 'Quận 1', ward: 'Bến Nghé',
      streetAddress: '2 Lê Lợi', isDefault: false,
    },
  ];
  let failSetDefault = true;
  let failDelete = true;

  api.defaults.adapter = async config => {
    requests.push(config);
    if (config.method === 'get' && config.url === '/users/me') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: profile } };
    }
    if (config.method === 'get' && config.url === '/users/me/addresses') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: addresses } };
    }
    if (config.method === 'patch' && config.url === '/users/me/addresses/2/default') {
      if (failSetDefault) {
        const err = new Error('Set default failed');
        err.isAxiosError = true;
        err.config = config;
        err.response = { status: 500, data: { error: { message: 'Không thể đặt địa chỉ mặc định.' } } };
        throw err;
      }
      addresses = addresses.map(a => ({ ...a, isDefault: a.id === 2 }));
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: addresses.find(a => a.id === 2) } };
    }
    if (config.method === 'delete' && config.url === '/users/me/addresses/1') {
      if (failDelete) {
        const err = new Error('Delete failed');
        err.isAxiosError = true;
        err.config = config;
        err.response = { status: 409, data: { error: { message: 'Không thể xóa địa chỉ này.' } } };
        throw err;
      }
      addresses = addresses.filter(a => a.id !== 1);
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: null } };
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: {} } };
  };

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await mount(
    h(QueryClientProvider, { client },
      h(AuthContext.Provider, { value: authValue() },
        h(MemoryRouter, null, h(AccountProfile), h(ToastViewport)))),
  );
  await flush();

  const rootEl = document.getElementById('root');

  // 1. setDefault failure renders inline alert immediately above address list and no error toast
  const setDefaultBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent === 'Đặt mặc định');
  await act(async () => { setDefaultBtn.click(); });
  await flush();

  const addressList = rootEl.querySelector('ul');
  assert.ok(addressList);
  assert.equal(addressList.previousElementSibling?.getAttribute('role'), 'alert');
  assert.match(addressList.previousElementSibling.textContent, /Không thể đặt địa chỉ mặc định\./);
  assert.equal(Boolean(rootEl.querySelector('[data-toast-kind="error"]')), false);
  assert.equal(rootEl.querySelectorAll('[role="alert"]').length, 1);

  // 2. Retrying setDefault successfully clears the inline alert and shows success toast
  failSetDefault = false;
  await act(async () => { setDefaultBtn.click(); });
  await flush();
  assert.equal(Boolean(rootEl.querySelector('[role="alert"]')), false);
  assert.match(rootEl.textContent, /Đã cập nhật địa chỉ giao hàng mặc định\./);

  // 3. deleteAddress failure renders inline alert above address list without error toast
  await act(async () => { clearToasts(); });
  const firstDeleteBtn = [...rootEl.querySelectorAll('button')].filter(b => b.textContent === 'Xóa')[0];
  await act(async () => { firstDeleteBtn.click(); });
  let confirmDeleteBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent === 'Xác nhận xóa');
  await act(async () => { confirmDeleteBtn.click(); });
  await flush();

  const currentAddressList = rootEl.querySelector('ul');
  assert.ok(currentAddressList);
  assert.equal(currentAddressList.previousElementSibling?.getAttribute('role'), 'alert');
  assert.match(currentAddressList.previousElementSibling.textContent, /Không thể xóa địa chỉ này\./);
  assert.equal(Boolean(rootEl.querySelector('[data-toast-kind="error"]')), false);
  assert.equal(rootEl.querySelectorAll('[role="alert"]').length, 1);

  // 4. Starting another address action (edit) clears the error immediately
  const editBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent === 'Chỉnh sửa');
  await act(async () => { editBtn.click(); });
  assert.equal(Boolean(rootEl.querySelector('[role="alert"]')), false);
  const cancelEditBtn = [...rootEl.querySelectorAll('form[aria-label="Chỉnh sửa địa chỉ"] button')]
    .find(b => b.textContent === 'Hủy');
  await act(async () => { cancelEditBtn.click(); });

  // 5. Trigger delete error again, then retry successfully -> clears alert and shows success toast
  confirmDeleteBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent === 'Xác nhận xóa');
  await act(async () => { confirmDeleteBtn.click(); });
  await flush();
  assert.equal(rootEl.querySelectorAll('[role="alert"]').length, 1);

  failDelete = false;
  confirmDeleteBtn = [...rootEl.querySelectorAll('button')].find(b => b.textContent === 'Xác nhận xóa');
  await act(async () => { confirmDeleteBtn.click(); });
  await flush();
  assert.equal(Boolean(rootEl.querySelector('[role="alert"]')), false);
  assert.match(rootEl.textContent, /Đã xóa địa chỉ giao hàng\./);
});
