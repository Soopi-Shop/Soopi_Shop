import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Mock the Clerk session and effect lifecycle, while exercising the real
// provider, route guard, Axios interceptor chain, and layout rendering.
const state = {
  auth: {},
  user: {},
  cleanups: [],
};
globalThis.__soopiAuthTest = state;

let server;
let AuthProviderWrapper;
let AuthSync;
let RequireAdmin;
let MainLayout;
let api;
let loadCurrentUser;
let client;
let feedback;

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
    plugins: [{
      name: 'auth-test-session',
      enforce: 'pre',
      transform(code, id) {
        const path = id.replaceAll('\\', '/');
        if (path.endsWith('/components/AuthProviderWrapper.tsx') ||
            path.endsWith('/components/AuthSync.tsx') ||
            path.endsWith('/components/AuthActions.tsx')) {
          code = code.replace("from '@clerk/react'", "from 'virtual:test-clerk'");
        }
        if (path.endsWith('/components/AuthSync.tsx')) {
          code = code.replace("from 'react'", "from 'virtual:test-effects'");
        }
        return code;
      },
      resolveId(id) {
        if (id.startsWith('virtual:test-')) return '\0' + id;
      },
      load(id) {
        if (id === '\0virtual:test-clerk') {
          return `
            import { createElement } from 'react';
            export const useAuth = () => globalThis.__soopiAuthTest.auth;
            export const useClerk = () => ({ signOut: async () => {} });
            export const ClerkFailed = () => null;
            export const Show = ({ when, children }) =>
              (when === 'signed-in') === globalThis.__soopiAuthTest.auth.isSignedIn ? children : null;
            export const SignInButton = ({ children }) => children;
            export const SignUpButton = ({ children }) => children;
            export const UserButton = () => createElement('button', null, 'Tài khoản');
          `;
        }
        if (id === '\0virtual:test-effects') {
          return `
            export const useLayoutEffect = (effect) => {
              globalThis.__soopiAuthTest.cleanups.push(effect());
            };
          `;
        }
      },
    }],
  });
  ({ AuthProviderWrapper } = await server.ssrLoadModule('/src/components/AuthProviderWrapper.tsx'));
  ({ AuthSync } = await server.ssrLoadModule('/src/components/AuthSync.tsx'));
  ({ RequireAdmin } = await server.ssrLoadModule('/src/components/RequireAdmin.tsx'));
  ({ MainLayout } = await server.ssrLoadModule('/src/layouts/MainLayout.tsx'));
  ({ default: api } = await server.ssrLoadModule('/src/lib/axios.ts'));
  ({ loadCurrentUser } = await server.ssrLoadModule('/src/lib/currentUser.ts'));
  feedback = await server.ssrLoadModule('/src/lib/apiFeedback.ts');
});

const cleanupEffects = () => {
  for (const cleanup of state.cleanups.splice(0)) cleanup?.();
};

beforeEach(() => {
  cleanupEffects();
  feedback.clearApiError();
  client?.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['current-user', 'session-admin'], { role: 'ADMIN', status: 'ACTIVE' });
  state.auth = { isLoaded: true, isSignedIn: true, sessionId: 'session-admin', getToken: async () => null };
  state.user = { isLoaded: true, user: { publicMetadata: { role: 'ADMIN' } } };
});

after(async () => {
  cleanupEffects();
  client?.clear();
  await server?.close();
  delete globalThis.__soopiAuthTest;
});

const renderAdmin = () => renderToString(
  h(MemoryRouter, { initialEntries: ['/admin/products'] },
    h(QueryClientProvider, { client }, h(AuthProviderWrapper, null,
      h(Routes, null,
        h(Route, {
          path: '/admin/*',
          element: h(RequireAdmin, null, h('div', null, 'Admin Products')),
        }),
      ),
    )),
  ),
);

test('fallback home renders without ClerkProvider or Clerk-dependent controls', () => {
  const html = renderToString(h(MemoryRouter, null, h(MainLayout)));
  assert.match(html, /Soopi Shop/);
  assert.doesNotMatch(html, /cl-userButton|Sign in/);
});

test('fallback mode blocks admin content', () => {
  const html = renderToString(h(MemoryRouter, null,
    h(RequireAdmin, null, h('div', null, 'Admin Products'))));
  assert.doesNotMatch(html, /Admin Products/);
});

for (const [name, auth, profile, allowed, loading] of [
  ['signed-out visitor with cached admin role', { isSignedIn: false }, { role: 'ADMIN', status: 'ACTIVE' }, false, false],
  ['DB customer despite Clerk ADMIN metadata', {}, { role: 'CUSTOMER', status: 'ACTIVE' }, false, false],
  ['DB staff', {}, { role: 'STAFF', status: 'ACTIVE' }, false, false],
  ['user without a DB role', {}, { status: 'ACTIVE' }, false, false],
  ['locked administrator', {}, { role: 'ADMIN', status: 'LOCKED' }, false, false],
  ['auth still loading', { isLoaded: false }, { role: 'ADMIN', status: 'ACTIVE' }, false, true],
  ['new session cannot reuse cached admin', { sessionId: 'session-other' }, null, false, true],
  ['DB administrator without Clerk metadata', {}, { role: 'ADMIN', status: 'ACTIVE' }, true, false],
]) {
  test(`admin route handles ${name}`, () => {
    Object.assign(state.auth, auth);
    if (profile) client.setQueryData(['current-user', state.auth.sessionId], profile);
    const html = renderAdmin();
    assert.equal(html.includes('Admin Products'), allowed);
    assert.equal(html.includes('role="status"'), loading);
  });
}

test('profile API failure denies admin even with previously cached ADMIN data', () => {
  const query = client.getQueryCache().find({ queryKey: ['current-user', 'session-admin'] });
  query.setState({ status: 'error', error: new Error('API unavailable') });
  const html = renderAdmin();
  assert.doesNotMatch(html, /Admin Products/);
  assert.match(html, /role="alert"/);
  assert.match(html, /thử lại/i);
});

test('guest admin access explains sign-in and provides registration', () => {
  state.auth.isSignedIn = false;
  const html = renderAdmin();
  assert.match(html, /Vui lòng đăng nhập bằng tài khoản quản trị/);
  assert.match(html, /Đăng ký/);
  assert.match(html, /Đăng nhập/);
});

test('non-admin access explains denied permission', () => {
  client.setQueryData(['current-user', 'session-admin'], { role: 'CUSTOMER', status: 'ACTIVE' });
  assert.match(renderAdmin(), /Bạn không có quyền truy cập trang quản trị/);
});

for (const [status, expected] of [
  [401, /Phiên đăng nhập đã hết hạn/],
  [403, /không có quyền truy cập/],
  [503, /Máy chủ đang gặp sự cố/],
  [undefined, /Không thể kết nối/],
]) {
  test(`API error ${status ?? 'network'} produces readable feedback`, async () => {
    await assert.rejects(api.get('/test', {
      adapter: async (config) => {
        throw { isAxiosError: true, config, response: status ? { status } : undefined };
      },
    }));
    assert.match(feedback.getApiError(), expected);
    feedback.clearApiError();
    assert.equal(feedback.getApiError(), null);
  });
}

test('profile errors are handled inline without a duplicate global notice', async () => {
  await assert.rejects(api.get('/users/me', {
    notifyOnError: false,
    adapter: async (config) => { throw { isAxiosError: true, config, response: { status: 401 } }; },
  }));
  assert.equal(feedback.getApiError(), null);
});

test('cancelled requests do not display an API error', async () => {
  await assert.rejects(api.get('/test', {
    adapter: async () => { throw { __CANCEL__: true }; },
  }));
  assert.equal(feedback.getApiError(), null);
});

test('API feedback notifies mounted subscribers and supports cleanup', () => {
  let updates = 0;
  const unsubscribe = feedback.subscribeApiErrors(() => { updates++; });
  feedback.showApiError('Lỗi kết nối');
  feedback.clearApiError();
  assert.equal(updates, 2);
  unsubscribe();
  feedback.showApiError('Lỗi khác');
  assert.equal(updates, 2);
});

test('current user request uses API v1, a fresh JWT, and the response envelope', async () => {
  const previousAdapter = api.defaults.adapter;
  let calls = 0;
  api.defaults.adapter = async (config) => {
    calls++;
    assert.equal(config.url, '/users/me');
    assert.equal(config.baseURL, 'http://localhost:8000/api/v1');
    assert.equal(config.headers.get('Authorization'), 'Bearer fresh-token');
    return { config, data: { success: true, data: { role: 'ADMIN', status: 'ACTIVE' } }, status: 200, statusText: 'OK', headers: {} };
  };
  try {
    assert.equal((await loadCurrentUser(async () => 'fresh-token')).role, 'ADMIN');
    await assert.rejects(loadCurrentUser(async () => null), /Authentication required/);
    assert.equal(calls, 1);
    api.defaults.adapter = async () => { throw new Error('API unavailable'); };
    await assert.rejects(loadCurrentUser(async () => 'token'), /API unavailable/);
  } finally {
    api.defaults.adapter = previousAdapter;
  }
});

const request = (headers) => api.get('/test', {
  headers,
  adapter: async (config) => ({
    config, data: config.headers.get('Authorization'),
    status: 200, statusText: 'OK', headers: {},
  }),
});

test('each request gets the current JWT and sign-out clears Authorization', async () => {
  let token = 'first-token';
  let calls = 0;
  state.auth.getToken = async () => { calls++; return token; };
  renderToString(h(AuthSync));
  assert.equal((await request()).data, 'Bearer first-token');
  token = 'refreshed-token';
  assert.equal((await request()).data, 'Bearer refreshed-token');
  token = null;
  assert.equal((await request({ Authorization: 'Bearer stale-token' })).data, undefined);
  assert.equal(calls, 3);
});

test('effect cleanup removes the interceptor before remounting', async () => {
  let calls = 0;
  state.auth.getToken = async () => { calls++; return 'token'; };
  renderToString(h(AuthSync));
  cleanupEffects();
  assert.equal((await request()).data, undefined);
  assert.equal(calls, 0);
  renderToString(h(AuthSync));
  assert.equal((await request()).data, 'Bearer token');
  assert.equal(calls, 1);
});

test('token retrieval failure prevents sending the request', async () => {
  state.auth.getToken = async () => { throw new Error('token unavailable'); };
  renderToString(h(AuthSync));
  let sent = false;
  await assert.rejects(api.get('/test', {
    adapter: async () => { sent = true; throw new Error('unexpected request'); },
  }), /token unavailable/);
  assert.equal(sent, false);
});
