import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h, useState } from 'react';
import { createServer } from 'vite';

let dom, server, createRoot, root, DatePicker;

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/admin/dashboard' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  ({ createRoot } = await import('react-dom/client'));

  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  ({ DatePicker } = await server.ssrLoadModule('/src/components/DatePicker.tsx'));
});

after(async () => {
  await server?.close();
  dom?.window.close();
});

beforeEach(() => {
  root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
});

function ControlledDatePicker({ initialValue = '', onChangeSpy, ...props }) {
  const [value, setValue] = useState(initialValue);
  return h(DatePicker, {
    ...props,
    value,
    onChange: (next) => {
      setValue(next);
      onChangeSpy?.(next);
    },
  });
}

async function renderPicker(props) {
  await act(async () => {
    root.render(h(ControlledDatePicker, props));
  });
}

test('renders Vietnamese trigger, opens calendar on Monday-first grid, and selects a date', async () => {
  const changes = [];
  await renderPicker({
    label: 'Từ ngày',
    initialValue: '',
    today: '2026-12-27',
    onChangeSpy: (v) => changes.push(v),
  });

  assert.equal(document.querySelector('input[type="date"]'), null);
  const trigger = document.querySelector('button[aria-label="Từ ngày"]');
  assert.ok(trigger);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.match(trigger.textContent ?? '', /dd\/mm\/yyyy/);

  const emptyValueSpan = trigger.querySelector('span');
  assert.ok(emptyValueSpan);
  assert.ok(emptyValueSpan.id);
  assert.equal(trigger.getAttribute('aria-label'), 'Từ ngày');
  assert.equal(trigger.getAttribute('aria-describedby'), emptyValueSpan.id);
  assert.equal(document.getElementById(trigger.getAttribute('aria-describedby'))?.textContent, 'dd/mm/yyyy');
  assert.ok(emptyValueSpan.classList.contains('tabular-nums'));
  assert.ok(emptyValueSpan.classList.contains('text-zinc-400'));
  assert.equal(emptyValueSpan.classList.contains('font-mono'), false);
  assert.equal(document.querySelector('.font-mono'), null);

  await act(async () => {
    trigger.click();
  });

  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog);
  assert.equal(document.querySelector('.font-mono'), null);
  assert.match(dialog.textContent ?? '', /Tháng 12, 2026/);

  const weekdayLabels = [...dialog.querySelectorAll('span')]
    .map((el) => el.textContent?.trim())
    .filter((txt) => ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].includes(txt));
  assert.deepEqual(weekdayLabels, ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']);

  const day15 = dialog.querySelector('button[data-date="2026-12-15"]');
  assert.ok(day15);
  assert.equal(day15.getAttribute('aria-label'), 'Ngày 15 tháng 12, 2026');

  await act(async () => {
    day15.click();
  });

  assert.deepEqual(changes, ['2026-12-15']);
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.match(trigger.textContent ?? '', /15\/12\/2026/);
  const selectedValueSpan = trigger.querySelector('span');
  assert.ok(selectedValueSpan);
  assert.equal(trigger.getAttribute('aria-describedby'), selectedValueSpan.id);
  assert.equal(document.getElementById(trigger.getAttribute('aria-describedby'))?.textContent, '15/12/2026');
  assert.ok(selectedValueSpan.classList.contains('tabular-nums'));
  assert.ok(selectedValueSpan.classList.contains('text-zinc-900'));
  assert.equal(selectedValueSpan.classList.contains('font-mono'), false);
  assert.equal(document.querySelector('.font-mono'), null);
  assert.equal(document.activeElement, trigger);
});

test('disables out-of-range dates and disables Today button when today is outside min/max', async () => {
  const changes = [];
  await renderPicker({
    label: 'Từ ngày',
    initialValue: '2026-12-15',
    min: '2026-12-10',
    max: '2026-12-20',
    today: '2026-12-27',
    onChangeSpy: (v) => changes.push(v),
  });

  const trigger = document.querySelector('button[aria-label="Từ ngày"]');
  await act(async () => {
    trigger.click();
  });

  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog);

  const day9 = dialog.querySelector('button[data-date="2026-12-09"]');
  const day10 = dialog.querySelector('button[data-date="2026-12-10"]');
  const day20 = dialog.querySelector('button[data-date="2026-12-20"]');
  const day21 = dialog.querySelector('button[data-date="2026-12-21"]');
  assert.equal(day9.disabled, true);
  assert.equal(day10.disabled, false);
  assert.equal(day20.disabled, false);
  assert.equal(day21.disabled, true);

  const todayBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Hôm nay');
  assert.ok(todayBtn);
  assert.equal(todayBtn.disabled, true);

  await act(async () => {
    day9.click();
    day21.click();
    todayBtn.click();
  });

  assert.deepEqual(changes, []);
  assert.match(trigger.textContent ?? '', /15\/12\/2026/);
});

test('navigates across months and years, clears value, and supports Today button when enabled', async () => {
  const changes = [];
  await renderPicker({
    label: 'Đến ngày',
    initialValue: '2026-12-27',
    min: '2026-01-01',
    max: '2027-12-31',
    today: '2026-12-27',
    onChangeSpy: (v) => changes.push(v),
  });

  const trigger = document.querySelector('button[aria-label="Đến ngày"]');
  assert.match(trigger.textContent ?? '', /27\/12\/2026/);

  await act(async () => {
    trigger.click();
  });

  const nextBtn = document.querySelector('button[aria-label="Tháng sau"]');
  await act(async () => {
    nextBtn.click();
  });
  assert.match(document.querySelector('[role="dialog"]').textContent ?? '', /Tháng 1, 2027/);

  const prevBtn = document.querySelector('button[aria-label="Tháng trước"]');
  await act(async () => {
    prevBtn.click();
  });
  assert.match(document.querySelector('[role="dialog"]').textContent ?? '', /Tháng 12, 2026/);

  const clearBtn = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === 'Xóa');
  await act(async () => {
    clearBtn.click();
  });

  assert.deepEqual(changes, ['']);
  assert.match(trigger.textContent ?? '', /dd\/mm\/yyyy/);
  assert.equal(document.querySelector('[role="dialog"]'), null);

  await act(async () => {
    trigger.click();
  });
  const todayBtn = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === 'Hôm nay');
  assert.equal(todayBtn.disabled, false);
  await act(async () => {
    todayBtn.click();
  });

  assert.deepEqual(changes, ['', '2026-12-27']);
  assert.match(trigger.textContent ?? '', /27\/12\/2026/);
});

test('supports keyboard navigation, Enter selection, Escape focus return, and outside click close', async () => {
  const changes = [];
  await renderPicker({
    label: 'Từ ngày',
    initialValue: '2026-12-15',
    today: '2026-12-27',
    onChangeSpy: (v) => changes.push(v),
  });

  const trigger = document.querySelector('button[aria-label="Từ ngày"]');
  await act(async () => {
    trigger.click();
  });

  let dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog);
  assert.equal(document.activeElement?.getAttribute('data-date'), '2026-12-15');

  await act(async () => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  });
  assert.equal(document.activeElement?.getAttribute('data-date'), '2026-12-16');

  await act(async () => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'PageUp', bubbles: true }));
  });
  assert.match(dialog.textContent ?? '', /Tháng 11, 2026/);
  assert.equal(document.activeElement?.getAttribute('data-date'), '2026-11-16');

  await act(async () => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.equal(document.activeElement, trigger);
  assert.deepEqual(changes, []);

  // Reopen, navigate with ArrowDown + Enter to select
  await act(async () => {
    trigger.click();
  });
  await act(async () => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  });
  assert.equal(document.activeElement?.getAttribute('data-date'), '2026-12-22');

  await act(async () => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  assert.deepEqual(changes, ['2026-12-22']);
  assert.equal(document.activeElement, trigger);

  // Reopen and click outside to close
  await act(async () => {
    trigger.click();
  });
  dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog);
  await act(async () => {
    document.body.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
  });
  assert.equal(document.querySelector('[role="dialog"]'), null);
});

test('positions calendar with inline left and width from documentElement.clientWidth (375) without transform', async () => {
  const origDocClientWidth = Object.getOwnPropertyDescriptor(document.documentElement, 'clientWidth');
  const origInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
  const origGetBCR = window.Element.prototype.getBoundingClientRect;

  const makeRect = (left, width) => ({
    x: left,
    y: 0,
    top: 0,
    left,
    width,
    height: 32,
    right: left + width,
    bottom: 32,
    toJSON() {
      return this;
    },
  });

  try {
    let viewportWidth = 375;
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      get: () => viewportWidth,
    });
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 451,
    });

    await renderPicker({
      label: 'Đến ngày',
      initialValue: '2026-12-27',
      today: '2026-12-27',
    });

    const trigger = document.querySelector('button[aria-label="Đến ngày"]');
    assert.ok(trigger);
    const wrapper = trigger.parentElement;
    assert.ok(wrapper);

    let dialogMeasured = false;
    window.Element.prototype.getBoundingClientRect = function () {
      if (this === wrapper || this === trigger) {
        return makeRect(179, 140);
      }
      if (this.getAttribute('role') === 'dialog') {
        dialogMeasured = true;
      }
      return makeRect(0, 0);
    };

    await act(async () => {
      trigger.click();
    });

    const dialog = document.querySelector('[role="dialog"]');
    assert.ok(dialog);
    assert.equal(dialog.style.left, '-88px');
    assert.equal(dialog.style.width, '272px');
    assert.equal(dialog.style.transform, '');
    assert.equal(dialogMeasured, false);
    assert.doesNotMatch(dialog.className, /\bleft-0\b|\bw-\[272px\]|\bmax-w-\[/);

    const leftOffset = Number.parseFloat(dialog.style.left);
    const width = Number.parseFloat(dialog.style.width);
    assert.equal(179 + leftOffset, 91);
    assert.equal(179 + leftOffset + width, 363);

    // Re-measuring on resize keeps computing from wrapper without measuring dialog
    await act(async () => {
      window.dispatchEvent(new window.Event('resize'));
    });
    assert.equal(dialog.style.left, '-88px');
    assert.equal(dialog.style.width, '272px');
    assert.equal(dialog.style.transform, '');
    assert.equal(dialogMeasured, false);

    // Narrow viewport shrinks calendar width to clientWidth - 24 and clamps to 12px padding
    viewportWidth = 280;
    await act(async () => {
      window.dispatchEvent(new window.Event('resize'));
    });
    assert.equal(dialog.style.width, '256px');
    assert.equal(dialog.style.left, '-167px');
    assert.equal(dialog.style.transform, '');
    assert.equal(dialogMeasured, false);
  } finally {
    window.Element.prototype.getBoundingClientRect = origGetBCR;
    if (origDocClientWidth) {
      Object.defineProperty(document.documentElement, 'clientWidth', origDocClientWidth);
    } else {
      delete document.documentElement.clientWidth;
    }
    if (origInnerWidth) {
      Object.defineProperty(window, 'innerWidth', origInnerWidth);
    }
  }
});

test('applies computed left immediately on first DOM insertion without transform and defaults when clientWidth is 0', async () => {
  const origDocClientWidth = Object.getOwnPropertyDescriptor(document.documentElement, 'clientWidth');
  const origGetBCR = window.Element.prototype.getBoundingClientRect;

  const makeRect = (left, width) => ({
    x: left,
    y: 0,
    top: 0,
    left,
    width,
    height: 32,
    right: left + width,
    bottom: 32,
    toJSON() {
      return this;
    },
  });

  let wrapper;
  try {
    await renderPicker({
      label: 'Đến ngày',
      initialValue: '2026-12-27',
      today: '2026-12-27',
    });

    const trigger = document.querySelector('button[aria-label="Đến ngày"]');
    assert.ok(trigger);
    wrapper = trigger.parentElement;
    assert.ok(wrapper);

    // Default jsdom clientWidth (0) falls back to left: 0px, width: 272px, no transform
    await act(async () => {
      trigger.click();
    });
    let dialog = document.querySelector('[role="dialog"]');
    assert.ok(dialog);
    assert.equal(dialog.style.left, '0px');
    assert.equal(dialog.style.width, '272px');
    assert.equal(dialog.style.transform, '');

    await act(async () => {
      trigger.click();
    });
    assert.equal(document.querySelector('[role="dialog"]'), null);

    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      value: 375,
    });
    window.Element.prototype.getBoundingClientRect = function () {
      if (this === wrapper || this === trigger) {
        return makeRect(179, 140);
      }
      return makeRect(0, 0);
    };

    let insertedStyle = null;
    const origAppendChild = wrapper.appendChild.bind(wrapper);
    const origInsertBefore = wrapper.insertBefore.bind(wrapper);
    const captureDialog = (node) => {
      if (node?.getAttribute?.('role') === 'dialog' && insertedStyle === null) {
        insertedStyle = {
          left: node.style.left,
          width: node.style.width,
          transform: node.style.transform,
        };
      }
    };
    wrapper.appendChild = (node) => {
      captureDialog(node);
      return origAppendChild(node);
    };
    wrapper.insertBefore = (node, refNode) => {
      captureDialog(node);
      return origInsertBefore(node, refNode);
    };

    await act(async () => {
      trigger.click();
    });

    dialog = document.querySelector('[role="dialog"]');
    assert.ok(dialog);
    assert.deepEqual(insertedStyle, { left: '-88px', width: '272px', transform: '' });
    assert.equal(dialog.style.left, '-88px');
    assert.equal(dialog.style.width, '272px');
    assert.equal(dialog.style.transform, '');
  } finally {
    if (wrapper) {
      delete wrapper.appendChild;
      delete wrapper.insertBefore;
    }
    window.Element.prototype.getBoundingClientRect = origGetBCR;
    if (origDocClientWidth) {
      Object.defineProperty(document.documentElement, 'clientWidth', origDocClientWidth);
    } else {
      delete document.documentElement.clientWidth;
    }
  }
});

test('renders custom placeholder when empty and displays formatted date once selected', async () => {
  await renderPicker({
    label: 'Từ ngày',
    initialValue: '',
    placeholder: 'Chọn ngày',
    today: '2026-12-27',
  });

  const trigger = document.querySelector('button[aria-label="Từ ngày"]');
  assert.ok(trigger);
  assert.match(trigger.textContent ?? '', /Chọn ngày/);

  await act(async () => {
    trigger.click();
  });
  const day12 = document.querySelector('button[data-date="2026-12-12"]');
  assert.ok(day12);
  await act(async () => {
    day12.click();
  });

  assert.match(trigger.textContent ?? '', /12\/12\/2026/);
});

test('arrow and page keys do not hijack focus outside the day grid while Escape still closes popup', async () => {
  await renderPicker({
    label: 'Từ ngày',
    initialValue: '2026-12-15',
    today: '2026-12-27',
  });

  const trigger = document.querySelector('button[aria-label="Từ ngày"]');
  await act(async () => {
    trigger.click();
  });

  const dialog = document.querySelector('[role="dialog"]');
  const prevBtn = dialog?.querySelector('button[aria-label="Tháng trước"]');
  assert.ok(dialog && prevBtn);

  await act(async () => {
    prevBtn.focus();
  });
  assert.equal(document.activeElement, prevBtn);

  const arrowEvent = new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
  await act(async () => {
    prevBtn.dispatchEvent(arrowEvent);
  });
  assert.equal(arrowEvent.defaultPrevented, false);
  assert.equal(document.activeElement, prevBtn);
  assert.match(dialog.textContent ?? '', /Tháng 12, 2026/);

  const pageUpEvent = new window.KeyboardEvent('keydown', { key: 'PageUp', bubbles: true, cancelable: true });
  await act(async () => {
    prevBtn.dispatchEvent(pageUpEvent);
  });
  assert.equal(pageUpEvent.defaultPrevented, false);
  assert.equal(document.activeElement, prevBtn);
  assert.match(dialog.textContent ?? '', /Tháng 12, 2026/);

  await act(async () => {
    prevBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  });
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.equal(document.activeElement, trigger);
});

test('pressing Escape inside a parent dialog guards cancel across microtasks via dialogGuard', async () => {
  dom.window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  dom.window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };

  let dialogCancelClosed = false;
  function DialogHarness() {
    const [openDialog, setOpenDialog] = useState(true);
    if (!openDialog) return null;
    return h('dialog', {
      ref: (el) => {
        if (el && !el.open) el.showModal();
      },
      onCancel: (event) => {
        if (!event.defaultPrevented) {
          dialogCancelClosed = true;
          setOpenDialog(false);
        }
      },
    },
    h(ControlledDatePicker, {
      label: 'Ngày bắt đầu',
      initialValue: '2026-12-15',
      today: '2026-12-27',
    }));
  }

  await act(async () => {
    root.render(h(DialogHarness));
  });

  const parentDialog = document.querySelector('dialog');
  const trigger = parentDialog?.querySelector('button[aria-label="Ngày bắt đầu"]');
  assert.ok(parentDialog && parentDialog.open && trigger);

  await act(async () => {
    trigger.click();
  });
  assert.ok(parentDialog.querySelector('[role="dialog"]'));

  const delayedCancel = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await Promise.resolve();
    parentDialog.dispatchEvent(delayedCancel);
  });
  assert.equal(delayedCancel.defaultPrevented, true);
  assert.equal(parentDialog.querySelector('[role="dialog"]'), null);
  assert.equal(parentDialog.open, true);
  assert.equal(dialogCancelClosed, false);
  assert.equal(document.activeElement, trigger);

  await new Promise((resolve) => setTimeout(resolve, 10));
  const nextCancel = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    parentDialog.dispatchEvent(nextCancel);
  });
  assert.equal(nextCancel.defaultPrevented, false);
  assert.equal(dialogCancelClosed, true);
});
