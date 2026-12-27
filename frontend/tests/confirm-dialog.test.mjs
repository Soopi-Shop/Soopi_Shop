import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { act, createElement as h, useState } from 'react';

let dom, server, createRoot, root, ConfirmDialog;

const settle = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 25));
  });
};
const button = (text, scope = document) =>
  [...scope.querySelectorAll('button')].find(item => item.textContent === text);

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no native modal implementation for <dialog>.
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  ({ createRoot } = await import('react-dom/client'));
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  ({ ConfirmDialog } = await server.ssrLoadModule('/src/components/ConfirmDialog.tsx'));
});

beforeEach(() => {
  root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
  await act(async () => root.unmount());
});

after(async () => {
  await server?.close();
  dom?.window.close();
});

test('focuses Cancel initially, wires aria attributes, and restores focus to opener on close', async () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    return h(
      'div',
      null,
      h('button', { type: 'button', onClick: () => setOpen(true) }, 'Mở xác nhận'),
      open && h(ConfirmDialog, {
        title: 'Ẩn sản phẩm?',
        message: '"CPU Box" sẽ không còn hiện với khách hàng.',
        confirmLabel: 'Ẩn sản phẩm',
        onConfirm: () => setOpen(false),
        onCancel: () => setOpen(false),
      }),
    );
  }

  await act(async () => root.render(h(Harness)));
  const opener = button('Mở xác nhận');
  assert.ok(opener);
  await act(async () => {
    opener.focus();
    opener.click();
  });

  const dialog = document.querySelector('dialog');
  assert.ok(dialog);
  assert.equal(dialog.open, true);

  const titleId = dialog.getAttribute('aria-labelledby');
  const descriptionId = dialog.getAttribute('aria-describedby');
  assert.ok(titleId);
  assert.ok(descriptionId);
  assert.equal(document.getElementById(titleId)?.textContent, 'Ẩn sản phẩm?');
  assert.equal(document.getElementById(descriptionId)?.textContent, '"CPU Box" sẽ không còn hiện với khách hàng.');

  const cancelBtn = button('Hủy', dialog);
  const confirmBtn = button('Ẩn sản phẩm', dialog);
  assert.ok(cancelBtn && confirmBtn);
  assert.equal(cancelBtn.getAttribute('type'), 'button');
  assert.equal(confirmBtn.getAttribute('type'), 'button');
  assert.equal(document.activeElement, cancelBtn);

  await act(async () => {
    cancelBtn.click();
  });
  assert.equal(document.querySelector('dialog'), null);
  assert.equal(document.activeElement, opener);
});

test('cancels on Escape key, native cancel event, and backdrop click, but not on inner content click', async () => {
  let cancelCount = 0;
  await act(async () => root.render(h(ConfirmDialog, {
    title: 'Xóa thông số?',
    message: '"Số nhân" sẽ bị xóa.',
    confirmLabel: 'Xóa thông số',
    onConfirm: () => {},
    onCancel: () => { cancelCount += 1; },
  })));

  const dialog = document.querySelector('dialog');
  assert.ok(dialog);

  const escEvent = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  await act(async () => {
    dialog.dispatchEvent(escEvent);
  });
  assert.equal(escEvent.defaultPrevented, true);
  assert.equal(cancelCount, 1);

  const cancelEvent = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    dialog.dispatchEvent(cancelEvent);
  });
  assert.equal(cancelEvent.defaultPrevented, true);
  assert.equal(cancelCount, 2);

  await act(async () => {
    dialog.querySelector('h2').click();
    dialog.querySelector('p').click();
  });
  assert.equal(cancelCount, 2);

  await act(async () => {
    dialog.click();
  });
  assert.equal(cancelCount, 3);
});

test('pending disables both buttons, updates label, and blocks Escape and backdrop dismissal', async () => {
  let confirmCount = 0;
  let cancelCount = 0;
  await act(async () => root.render(h(ConfirmDialog, {
    title: 'Ẩn sản phẩm?',
    message: 'Nội dung xác nhận.',
    confirmLabel: 'Ẩn sản phẩm',
    pending: true,
    onConfirm: () => { confirmCount += 1; },
    onCancel: () => { cancelCount += 1; },
  })));

  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);
  const cancelBtn = button('Hủy', dialog);
  const confirmBtn = button('Đang xử lý...', dialog);
  assert.ok(cancelBtn && confirmBtn);
  assert.equal(cancelBtn.disabled, true);
  assert.equal(confirmBtn.disabled, true);

  await act(async () => {
    cancelBtn.click();
    confirmBtn.click();
    dialog.click();
  });
  const escEvent = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  const cancelEvent = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    dialog.dispatchEvent(escEvent);
    dialog.dispatchEvent(cancelEvent);
  });

  assert.equal(escEvent.defaultPrevented, true);
  assert.equal(cancelEvent.defaultPrevented, true);
  assert.equal(confirmCount, 0);
  assert.equal(cancelCount, 0);
});

test('prevents duplicate submission on rapid confirm clicks and renders catalogError in alert', async () => {
  let confirmCount = 0;
  let finishRequest;
  const onConfirm = () => {
    confirmCount += 1;
    return new Promise(resolve => { finishRequest = resolve; });
  };

  await act(async () => root.render(h(ConfirmDialog, {
    title: 'Ẩn SKU?',
    message: 'SKU CPU-001 sẽ bị ẩn.',
    confirmLabel: 'Ẩn SKU',
    error: { isAxiosError: true, response: { status: 409, data: { error: { code: 'CATALOG_IN_USE', message: 'SKU đang được sử dụng.' } } } },
    onConfirm,
    onCancel: () => {},
  })));

  const dialog = document.querySelector('dialog');
  const alert = dialog.querySelector('[role="alert"]');
  assert.ok(alert);
  assert.equal(alert.textContent, 'SKU đang được sử dụng.');

  const confirmBtn = button('Ẩn SKU', dialog);
  await act(async () => {
    confirmBtn.click();
    confirmBtn.click();
  });
  assert.equal(confirmCount, 1);

  finishRequest();
  await settle();

  await act(async () => {
    confirmBtn.click();
  });
  assert.equal(confirmCount, 2);
});

test('uses danger confirm styling by default and black confirm styling when tone is default', async () => {
  await act(async () => root.render(h(ConfirmDialog, {
    title: 'Khóa tài khoản?',
    message: 'Tài khoản sẽ bị khóa.',
    confirmLabel: 'Khóa tài khoản',
    onConfirm: () => {},
    onCancel: () => {},
  })));

  const dangerConfirmBtn = button('Khóa tài khoản', document.querySelector('dialog'));
  assert.ok(dangerConfirmBtn);
  assert.match(dangerConfirmBtn.className, /\bborder-red-600\b/);
  assert.match(dangerConfirmBtn.className, /\btext-red-700\b/);
  assert.doesNotMatch(dangerConfirmBtn.className, /\bbg-zinc-950\b/);

  await act(async () => root.render(h(ConfirmDialog, {
    title: 'Mở khóa tài khoản?',
    message: 'Tài khoản sẽ dùng lại được.',
    confirmLabel: 'Mở khóa',
    tone: 'default',
    onConfirm: () => {},
    onCancel: () => {},
  })));

  const defaultConfirmBtn = button('Mở khóa', document.querySelector('dialog'));
  assert.ok(defaultConfirmBtn);
  assert.match(defaultConfirmBtn.className, /\bborder-zinc-950\b/);
  assert.match(defaultConfirmBtn.className, /\bbg-zinc-950\b/);
  assert.match(defaultConfirmBtn.className, /\btext-white\b/);
  assert.doesNotMatch(defaultConfirmBtn.className, /\bborder-red-600\b/);
});
