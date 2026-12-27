import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';

let dom, server, createRoot, root, ToastViewport, toastLib, apiFeedback;

const getViewport = () => document.querySelector('[data-toast-viewport]');
const getToastCards = () => [...(getViewport()?.children ?? [])];
const getSuccessToasts = () => getToastCards().filter((el) => el.getAttribute('role') !== 'alert');
const getAlertToasts = () => [...(getViewport()?.querySelectorAll('[role="alert"]') ?? [])];

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.Event = dom.window.Event;
  globalThis.MouseEvent = dom.window.MouseEvent;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  ({ createRoot } = await import('react-dom/client'));

  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  ({ ToastViewport } = await server.ssrLoadModule('/src/components/ToastViewport.tsx'));
  toastLib = await server.ssrLoadModule('/src/lib/toast.ts');
  apiFeedback = await server.ssrLoadModule('/src/lib/apiFeedback.ts');
});

beforeEach(() => {
  toastLib.clearToasts();
  apiFeedback.clearApiError();
  root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
  if (root) {
    await act(async () => {
      root.unmount();
    });
    root = null;
  }
  toastLib.clearToasts();
  apiFeedback.clearApiError();
  mock.timers.reset();
});

after(async () => {
  await server?.close();
  dom?.window.close();
});

async function mountViewport(initialEntries = ['/']) {
  await act(async () => {
    root.render(
      h(
        MemoryRouter,
        { initialEntries },
        h(ToastViewport),
        h(
          Routes,
          null,
          h(Route, { path: '/', element: h('div', null, 'Trang chủ') }),
          h(Route, { path: '/cart', element: h('div', null, 'Trang giỏ hàng') }),
        ),
      ),
    );
  });
}

test('always renders live region viewport with popover="manual" and overrides default popover styles even when empty', async () => {
  await mountViewport();

  const viewport = getViewport();
  assert.ok(viewport);
  assert.equal(viewport.getAttribute('aria-live'), 'polite');
  assert.equal(viewport.getAttribute('aria-atomic'), 'false');
  assert.equal(viewport.getAttribute('role'), null);
  assert.equal(viewport.getAttribute('popover'), 'manual');
  assert.equal(viewport.children.length, 0);

  const classes = viewport.className.split(/\s+/);
  for (const expectedClass of [
    'pointer-events-none',
    'm-0',
    'p-0',
    'border-0',
    'bg-transparent',
    'inset-auto',
    'text-inherit',
    'overflow-visible',
  ]) {
    assert.ok(classes.includes(expectedClass), `Missing class ${expectedClass} on ToastViewport`);
  }
});

test('shows success toast without role="status" for 4s and error toast (role="alert") for 8s using fake timers', async () => {
  await mountViewport();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  try {
    await act(async () => {
      toastLib.showToast({ kind: 'success', text: 'Đã lưu sản phẩm.' });
      toastLib.showToast({ kind: 'error', text: 'Lưu thất bại.' });
    });

    const successEl = getSuccessToasts()[0];
    const alertEl = getAlertToasts()[0];
    assert.ok(successEl);
    assert.ok(alertEl);
    assert.equal(successEl.getAttribute('role'), null);
    assert.equal(document.querySelector('[role="status"]'), null);
    assert.match(successEl.textContent ?? '', /Đã lưu sản phẩm\./);
    assert.match(alertEl.textContent ?? '', /Lưu thất bại\./);

    await act(async () => {
      mock.timers.tick(3999);
    });
    assert.equal(getSuccessToasts().length, 1);
    assert.equal(getAlertToasts().length, 1);

    await act(async () => {
      mock.timers.tick(1);
    });
    assert.equal(getSuccessToasts().length, 0);
    assert.equal(getAlertToasts().length, 1);

    await act(async () => {
      mock.timers.tick(3999);
    });
    assert.equal(getAlertToasts().length, 1);

    await act(async () => {
      mock.timers.tick(1);
    });
    assert.equal(getAlertToasts().length, 0);
    assert.equal(toastLib.getToasts().length, 0);
  } finally {
    mock.timers.reset();
  }
});

test('pauses auto-dismiss on hover and focus, then resumes remaining time on leave/blur', async () => {
  await mountViewport();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  try {
    await act(async () => {
      toastLib.showToast({ kind: 'success', text: 'Đã cập nhật.' });
    });

    const toastEl = getSuccessToasts()[0];
    assert.ok(toastEl);

    await act(async () => {
      mock.timers.tick(1500);
    });

    await act(async () => {
      toastEl.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
    });
    await act(async () => {
      mock.timers.tick(10000);
    });
    assert.equal(getSuccessToasts().length, 1, 'Toast must remain visible while hovered');

    await act(async () => {
      toastEl.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    });
    await act(async () => {
      mock.timers.tick(2499);
    });
    assert.equal(getSuccessToasts().length, 1, 'Toast must wait full remaining duration after leave');

    await act(async () => {
      mock.timers.tick(1);
    });
    assert.equal(getSuccessToasts().length, 0);

    // Focus pause & blur resume
    await act(async () => {
      toastLib.showToast({ kind: 'success', text: 'Đang focus.' });
    });
    const closeBtn = getViewport()?.querySelector('button[aria-label="Đóng thông báo"]');
    assert.ok(closeBtn);

    await act(async () => {
      mock.timers.tick(1000);
    });
    await act(async () => {
      closeBtn.focus();
    });
    await act(async () => {
      mock.timers.tick(6000);
    });
    assert.equal(getSuccessToasts().length, 1, 'Toast must remain visible while focused');

    await act(async () => {
      closeBtn.blur();
    });
    await act(async () => {
      mock.timers.tick(2999);
    });
    assert.equal(getSuccessToasts().length, 1);

    await act(async () => {
      mock.timers.tick(1);
    });
    assert.equal(getSuccessToasts().length, 0);
  } finally {
    mock.timers.reset();
  }
});

test('close button dismisses the toast immediately', async () => {
  await mountViewport();
  await act(async () => {
    toastLib.showToast({ kind: 'success', text: 'Đã ẩn đánh giá.' });
  });

  const closeBtn = getViewport()?.querySelector('button[aria-label="Đóng thông báo"]');
  assert.ok(closeBtn);
  await act(async () => {
    closeBtn.click();
  });

  assert.equal(getToastCards().length, 0);
  assert.equal(toastLib.getToasts().length, 0);
});

test('keeps at most 3 toasts and drops the oldest when a 4th is added', async () => {
  await mountViewport();
  await act(async () => {
    toastLib.showToast({ kind: 'success', text: 'Thông báo 1' });
    toastLib.showToast({ kind: 'success', text: 'Thông báo 2' });
    toastLib.showToast({ kind: 'success', text: 'Thông báo 3' });
    toastLib.showToast({ kind: 'success', text: 'Thông báo 4' });
  });

  assert.equal(toastLib.getToasts().length, 3);
  assert.equal(getToastCards().length, 3);
  const text = getViewport()?.textContent ?? '';
  assert.doesNotMatch(text, /Thông báo 1/);
  assert.match(text, /Thông báo 2/);
  assert.match(text, /Thông báo 3/);
  assert.match(text, /Thông báo 4/);
});

test('deduplicates same kind and text while resetting its auto-dismiss timer and chaining onDismiss callbacks', async () => {
  await mountViewport();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  try {
    const dismissed = [];
    let id1;
    let id2;
    await act(async () => {
      id1 = toastLib.showToast({
        kind: 'success',
        text: 'Đã lưu thay đổi.',
        onDismiss: (id) => dismissed.push(['first', id]),
      });
    });

    await act(async () => {
      mock.timers.tick(3000);
    });
    assert.equal(getSuccessToasts().length, 1);

    await act(async () => {
      id2 = toastLib.showToast({
        kind: 'success',
        text: 'Đã lưu thay đổi.',
        onDismiss: (id) => dismissed.push(['second', id]),
      });
    });
    assert.equal(id2, id1);
    assert.equal(toastLib.getToasts().length, 1);
    assert.equal(getSuccessToasts().length, 1);
    assert.deepEqual(dismissed, []);

    // 2s after duplicate (5s after first): still visible because timer reset to 4s
    await act(async () => {
      mock.timers.tick(2000);
    });
    assert.equal(getSuccessToasts().length, 1);

    await act(async () => {
      mock.timers.tick(1999);
    });
    assert.equal(getSuccessToasts().length, 1);

    await act(async () => {
      mock.timers.tick(1);
    });
    assert.equal(getSuccessToasts().length, 0);
    assert.deepEqual(dismissed, [['first', id1], ['second', id1]]);

    // Same text with different kind creates a separate toast
    await act(async () => {
      toastLib.showToast({ kind: 'success', text: 'Trùng nội dung' });
      toastLib.showToast({ kind: 'error', text: 'Trùng nội dung' });
    });
    assert.equal(toastLib.getToasts().length, 2);
    assert.equal(getSuccessToasts().length, 1);
    assert.equal(getAlertToasts().length, 1);
  } finally {
    mock.timers.reset();
  }
});

test('action link navigates and dismisses the toast on click', async () => {
  await mountViewport(['/']);
  await act(async () => {
    toastLib.showToast({
      kind: 'success',
      text: 'Đã thêm vào giỏ hàng.',
      action: { label: 'Xem giỏ hàng', to: '/cart' },
    });
  });

  const actionLink = getViewport()?.querySelector('a[href="/cart"]');
  assert.ok(actionLink);
  assert.equal(actionLink.textContent, 'Xem giỏ hàng');

  await act(async () => {
    actionLink.click();
  });

  assert.equal(getToastCards().length, 0);
  assert.match(document.body.textContent ?? '', /Trang giỏ hàng/);
});

test('global API errors render in the same viewport stack, auto-dismiss after 8s, and re-show identical errors', async () => {
  await mountViewport();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  try {
    await act(async () => {
      toastLib.showToast({ kind: 'success', text: 'Đã lưu.' });
      apiFeedback.showApiError('Máy chủ đang gặp sự cố.');
    });

    const viewports = document.querySelectorAll('[data-toast-viewport]');
    assert.equal(viewports.length, 1);
    assert.equal(document.querySelectorAll('.fixed').length, 1);
    assert.equal(getSuccessToasts().length, 1);
    const alertEl = viewports[0].querySelector('[role="alert"]');
    assert.ok(alertEl);
    assert.match(alertEl.textContent ?? '', /Máy chủ đang gặp sự cố\./);
    assert.equal(apiFeedback.getApiError(), 'Máy chủ đang gặp sự cố.');

    await act(async () => {
      mock.timers.tick(7999);
    });
    assert.equal(getSuccessToasts().length, 0);
    assert.equal(getAlertToasts().length, 1);

    await act(async () => {
      mock.timers.tick(1);
    });
    assert.equal(getAlertToasts().length, 0);
    assert.equal(apiFeedback.getApiError(), null);

    // Same error message triggered again must reappear
    await act(async () => {
      apiFeedback.showApiError('Máy chủ đang gặp sự cố.');
    });
    assert.equal(getAlertToasts().length, 1);
    assert.match(getAlertToasts()[0].textContent ?? '', /Máy chủ đang gặp sự cố\./);
    assert.equal(apiFeedback.getApiError(), 'Máy chủ đang gặp sự cố.');

    await act(async () => {
      apiFeedback.clearApiError();
    });
    assert.equal(getAlertToasts().length, 0);
    assert.equal(apiFeedback.getApiError(), null);
  } finally {
    mock.timers.reset();
  }
});

test('promotes popover to top layer over open dialog and hides popover when empty', async () => {
  await mountViewport();
  const viewport = getViewport();
  assert.ok(viewport);

  const calls = [];
  viewport.showPopover = () => {
    calls.push('show');
  };
  viewport.hidePopover = () => {
    calls.push('hide');
  };

  await act(async () => {
    toastLib.showToast({ kind: 'success', text: 'Thông báo đầu tiên' });
  });
  assert.deepEqual(calls, ['show']);

  const openDialog = document.createElement('dialog');
  openDialog.setAttribute('open', '');
  document.body.appendChild(openDialog);
  try {
    await act(async () => {
      toastLib.showToast({ kind: 'success', text: 'Thông báo khi dialog mở' });
    });
    assert.deepEqual(calls, ['show', 'hide', 'show']);

    await act(async () => {
      toastLib.clearToasts();
    });
    assert.deepEqual(calls, ['show', 'hide', 'show', 'hide']);
  } finally {
    openDialog.remove();
  }
});

test('unmounting ToastViewport cleans up pending auto-dismiss timers', async () => {
  await mountViewport();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  try {
    await act(async () => {
      toastLib.showToast({ kind: 'success', text: 'Tạm giữ' });
    });
    assert.equal(toastLib.getToasts().length, 1);

    await act(async () => {
      root.unmount();
    });
    root = null;

    await act(async () => {
      mock.timers.tick(10000);
    });
    assert.equal(toastLib.getToasts().length, 1);
  } finally {
    mock.timers.reset();
  }
});
