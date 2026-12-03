import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';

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

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    server: { middlewareMode: true },
    plugins: [{
      name: 'auth-test-session',
      enforce: 'pre',
      transform(code, id) {
        const path = id.replaceAll('\\', '/');
        if (path.endsWith('/components/AuthProviderWrapper.tsx') ||
            path.endsWith('/components/AuthSync.tsx')) {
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
            export const useAuth = () => globalThis.__soopiAuthTest.auth;
            export const useUser = () => globalThis.__soopiAuthTest.user;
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
});

const cleanupEffects = () => {
  for (const cleanup of state.cleanups.splice(0)) cleanup?.();
};

beforeEach(() => {
  cleanupEffects();
  state.auth = { isLoaded: true, isSignedIn: true, getToken: async () => null };
  state.user = { isLoaded: true, user: { publicMetadata: { role: 'ADMIN' } } };
});

after(async () => {
  cleanupEffects();
  await server?.close();
  delete globalThis.__soopiAuthTest;
});

const renderAdmin = () => renderToString(
  h(MemoryRouter, { initialEntries: ['/admin/products'] },
    h(AuthProviderWrapper, null,
      h(Routes, null,
        h(Route, {
          path: '/admin/*',
          element: h(RequireAdmin, null, h('div', null, 'Admin Products')),
        }),
      ),
    ),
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

for (const [name, auth, user, allowed, loading] of [
  ['signed-out visitor', { isSignedIn: false }, { user: null }, false, false],
  ['regular user', {}, { user: { publicMetadata: { role: 'CUSTOMER' } } }, false, false],
  ['user without a role', {}, { user: { publicMetadata: {} } }, false, false],
  ['client-editable role', {}, { user: { publicMetadata: {}, unsafeMetadata: { role: 'ADMIN' } } }, false, false],
  ['auth still loading', { isLoaded: false }, {}, false, true],
  ['user still loading', {}, { isLoaded: false }, false, true],
  ['administrator', {}, {}, true, false],
]) {
  test(`admin route handles ${name}`, () => {
    Object.assign(state.auth, auth);
    Object.assign(state.user, user);
    const html = renderAdmin();
    assert.equal(html.includes('Admin Products'), allowed);
    assert.equal(html.includes('role="status"'), loading);
  });
}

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
