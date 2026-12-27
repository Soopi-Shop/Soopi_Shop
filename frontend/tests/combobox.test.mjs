import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { act, createElement as h, useState } from 'react';

let dom, server, createRoot, root, Combobox;

const click = async el => {
  assert.ok(el);
  await act(async () => {
    el.click();
  });
};

const pressKey = async (target, key) => {
  assert.ok(target);
  const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  await act(async () => {
    target.dispatchEvent(event);
  });
  return event;
};

const setInputValue = async (el, value) => {
  assert.ok(el);
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};

function ControlledCombobox({ initial = '', onChangeSpy, ...props }) {
  const [value, setValue] = useState(initial);
  return h(Combobox, {
    ...props,
    value,
    onChange: next => {
      setValue(next);
      onChangeSpy?.(next);
    },
  });
}

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  dom.window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  ({ createRoot } = await import('react-dom/client'));
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  ({ Combobox } = await server.ssrLoadModule('/src/components/Combobox.tsx'));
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

async function mount(element) {
  await act(async () => {
    root.render(element);
  });
}

test('mouse selection, ARIA attributes, separate label focus, and sm size styling', async () => {
  const changes = [];
  const options = [
    { value: '', label: 'Tất cả trạng thái' },
    { value: 'true', label: 'Đang bật' },
    { value: 'false', label: 'Đã tắt' },
  ];

  await mount(
    h('div', null,
      h(ControlledCombobox, {
        label: 'Trạng thái',
        initial: '',
        options,
        onChangeSpy: val => changes.push(val),
      }),
      h(ControlledCombobox, {
        ariaLabel: 'Sắp xếp',
        size: 'sm',
        initial: 'true',
        options,
      }),
    ),
  );

  assert.equal(document.querySelector('label'), null);
  const triggers = [...document.querySelectorAll('button[role="combobox"]')];
  assert.equal(triggers.length, 2);

  const trigger = triggers[0];
  assert.equal(trigger.getAttribute('type'), 'button');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(trigger.getAttribute('aria-controls'), null);
  assert.equal(trigger.textContent.trim(), 'Tất cả trạng thái');

  const labelId = trigger.getAttribute('aria-labelledby');
  assert.ok(labelId);
  const labelEl = document.getElementById(labelId);
  assert.equal(labelEl?.textContent, 'Trạng thái');

  await click(labelEl);
  assert.equal(document.activeElement, trigger);

  await click(trigger);
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  const listbox = document.querySelector('[role="listbox"]');
  assert.ok(listbox);
  assert.equal(trigger.getAttribute('aria-controls'), listbox.id);

  const optionEls = [...listbox.querySelectorAll('[role="option"]')];
  assert.equal(optionEls.length, 3);
  assert.equal(optionEls[0].getAttribute('aria-selected'), 'true');
  assert.ok(optionEls[0].querySelector('svg'));
  assert.equal(optionEls[1].getAttribute('aria-selected'), 'false');

  await click(optionEls[1]);
  assert.deepEqual(changes, ['true']);
  assert.equal(trigger.textContent.trim(), 'Đang bật');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(document.querySelector('[role="listbox"]'), null);
  assert.equal(document.activeElement, trigger);

  const smallTrigger = triggers[1];
  assert.equal(smallTrigger.getAttribute('aria-label'), 'Sắp xếp');
  assert.ok(smallTrigger.classList.contains('text-xs'));
  assert.ok(smallTrigger.classList.contains('font-semibold'));
});

test('keyboard navigation skips disabled options, supports Home/End/typeahead/Tab, and scrolls to selected option', async () => {
  const scrolledLabels = [];
  const origScrollIntoView = dom.window.HTMLElement.prototype.scrollIntoView;
  dom.window.HTMLElement.prototype.scrollIntoView = function () {
    scrolledLabels.push(this.textContent.trim());
  };

  try {
    const changes = [];
    const options = [
      { value: 'a', label: 'An ninh' },
      { value: 'b', label: 'Bảo hành', disabled: true },
      { value: 'c', label: 'Cấu hình' },
      { value: 'd', label: 'Đổi trả' },
    ];

    await mount(
      h(ControlledCombobox, {
        label: 'Chủ đề',
        initial: 'a',
        options,
        onChangeSpy: val => changes.push(val),
      }),
    );

    const trigger = document.querySelector('button[role="combobox"]');
    await act(async () => trigger.focus());

    await pressKey(trigger, 'ArrowDown');
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(document.getElementById(trigger.getAttribute('aria-activedescendant'))?.textContent.trim(), 'An ninh');
    assert.ok(scrolledLabels.includes('An ninh'));

    // ArrowDown skips disabled "Bảo hành"
    await pressKey(trigger, 'ArrowDown');
    assert.equal(document.getElementById(trigger.getAttribute('aria-activedescendant'))?.textContent.trim(), 'Cấu hình');

    // ArrowUp skips disabled "Bảo hành" back to "An ninh"
    await pressKey(trigger, 'ArrowUp');
    assert.equal(document.getElementById(trigger.getAttribute('aria-activedescendant'))?.textContent.trim(), 'An ninh');

    // End / Home
    await pressKey(trigger, 'End');
    assert.equal(document.getElementById(trigger.getAttribute('aria-activedescendant'))?.textContent.trim(), 'Đổi trả');
    await pressKey(trigger, 'Home');
    assert.equal(document.getElementById(trigger.getAttribute('aria-activedescendant'))?.textContent.trim(), 'An ninh');

    // Typeahead without search input jumps to "Đổi trả" when typing "d"
    await pressKey(trigger, 'd');
    assert.equal(document.getElementById(trigger.getAttribute('aria-activedescendant'))?.textContent.trim(), 'Đổi trả');

    await pressKey(trigger, 'Enter');
    assert.deepEqual(changes, ['d']);
    assert.equal(document.querySelector('[role="listbox"]'), null);
    assert.equal(document.activeElement, trigger);

    // Space opens and Tab closes without preventing default navigation
    await pressKey(trigger, ' ');
    assert.ok(document.querySelector('[role="listbox"]'));
    const tabEvent = await pressKey(trigger, 'Tab');
    assert.equal(tabEvent.defaultPrevented, false);
    assert.equal(document.querySelector('[role="listbox"]'), null);
  } finally {
    dom.window.HTMLElement.prototype.scrollIntoView = origScrollIntoView;
  }
});

test('disabled options cannot be clicked and disabled combobox cannot open', async () => {
  const changes = [];
  const options = [
    { value: 'a', label: 'Khả dụng' },
    { value: 'b', label: 'Đã khóa', disabled: true },
  ];

  await mount(
    h('div', null,
      h(ControlledCombobox, {
        label: 'Lựa chọn',
        initial: 'a',
        options,
        onChangeSpy: val => changes.push(val),
      }),
      h(ControlledCombobox, {
        label: 'Bị khóa',
        initial: 'a',
        disabled: true,
        options,
      }),
    ),
  );

  const [enabledTrigger, disabledTrigger] = [...document.querySelectorAll('button[role="combobox"]')];

  await click(enabledTrigger);
  const disabledOpt = [...document.querySelectorAll('[role="option"]')]
    .find(el => el.textContent.trim() === 'Đã khóa');
  assert.ok(disabledOpt);
  assert.equal(disabledOpt.getAttribute('aria-disabled'), 'true');
  await click(disabledOpt);
  assert.deepEqual(changes, []);
  assert.ok(document.querySelector('[role="listbox"]'));

  assert.equal(disabledTrigger.disabled, true);
  await click(disabledTrigger);
  await pressKey(disabledTrigger, 'Enter');
  assert.equal(disabledTrigger.getAttribute('aria-expanded'), 'false');
});

test('searchable combobox auto-enables over 8 options and filters Vietnamese accents including đ/d', async () => {
  const changes = [];
  const options = [
    { value: '1', label: 'Bo mạch chủ' },
    { value: '2', label: 'Bộ vi xử lý' },
    { value: '3', label: 'Card đồ họa' },
    { value: '4', label: 'Điện thoại' },
    { value: '5', label: 'Màn hình' },
    { value: '6', label: 'Nguồn máy tính' },
    { value: '7', label: 'Ổ cứng SSD' },
    { value: '8', label: 'Phụ kiện' },
    { value: '9', label: 'Tản nhiệt nước' },
  ];

  await mount(
    h(ControlledCombobox, {
      label: 'Danh mục',
      initial: '1',
      options,
      onChangeSpy: val => changes.push(val),
    }),
  );

  const trigger = document.querySelector('button[role="combobox"]');
  await click(trigger);

  const searchInput = document.querySelector('input[placeholder="Tìm..."]');
  assert.ok(searchInput);
  assert.equal(document.activeElement, searchInput);
  assert.equal(document.querySelectorAll('[role="combobox"]').length, 1);
  assert.equal(searchInput.getAttribute('role'), 'searchbox');
  assert.equal(searchInput.getAttribute('aria-expanded'), null);
  assert.equal(searchInput.getAttribute('aria-autocomplete'), null);
  assert.equal(searchInput.getAttribute('aria-controls'), document.querySelector('[role="listbox"]')?.id);
  assert.equal(searchInput.getAttribute('aria-label'), 'Tìm danh mục');

  await setInputValue(searchInput, 'dien thoai');
  let visibleOptions = [...document.querySelectorAll('[role="option"]')];
  assert.equal(visibleOptions.length, 1);
  assert.equal(visibleOptions[0].textContent.trim(), 'Điện thoại');
  assert.equal(searchInput.getAttribute('aria-activedescendant'), visibleOptions[0].id);

  await setInputValue(searchInput, 'DO HOA');
  visibleOptions = [...document.querySelectorAll('[role="option"]')];
  assert.equal(visibleOptions.length, 1);
  assert.equal(visibleOptions[0].textContent.trim(), 'Card đồ họa');

  await setInputValue(searchInput, 'khong ton tai');
  assert.equal(document.querySelectorAll('[role="option"]').length, 0);
  assert.ok(document.querySelector('[role="listbox"]')?.textContent.includes('Không có lựa chọn phù hợp'));

  await setInputValue(searchInput, 'phu kien');
  await pressKey(searchInput, 'Enter');
  assert.deepEqual(changes, ['8']);
  assert.equal(trigger.textContent.trim(), 'Phụ kiện');
  assert.equal(document.activeElement, trigger);
});

test('pressing Escape inside a dialog closes only the listbox, not the dialog', async () => {
  let dialogCancelClosed = false;

  function DialogHarness() {
    const [openDialog, setOpenDialog] = useState(true);

    if (!openDialog) return null;
    return h('dialog', {
      ref: el => {
        if (el && !el.open) {
          el.showModal();
        }
      },
      onCancel: event => {
        if (!event.defaultPrevented) {
          dialogCancelClosed = true;
          setOpenDialog(false);
        }
      },
    },
    h(ControlledCombobox, {
      label: 'Danh mục',
      searchable: true,
      initial: '1',
      options: [
        { value: '1', label: 'Phụ kiện' },
        { value: '2', label: 'Màn hình' },
      ],
    }));
  }

  await mount(h(DialogHarness));
  const dialog = document.querySelector('dialog');
  assert.ok(dialog && dialog.open);

  const trigger = dialog.querySelector('button[role="combobox"]');
  await click(trigger);
  assert.ok(dialog.querySelector('[role="listbox"]'));

  // Cancel fired after microtask flush (before setTimeout 0) is still prevented
  const delayedCancel = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await Promise.resolve();
    dialog.dispatchEvent(delayedCancel);
  });
  assert.equal(delayedCancel.defaultPrevented, true);
  assert.equal(dialog.querySelector('[role="listbox"]'), null);
  assert.equal(dialog.open, true);
  assert.equal(dialogCancelClosed, false);
  assert.equal(document.activeElement, trigger);

  await new Promise(resolve => setTimeout(resolve, 10));

  // Direct cancel event while listbox is open is also prevented
  await click(trigger);
  assert.ok(dialog.querySelector('[role="listbox"]'));
  const cancelEvent = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    dialog.dispatchEvent(cancelEvent);
  });
  assert.equal(cancelEvent.defaultPrevented, true);
  assert.equal(dialog.querySelector('[role="listbox"]'), null);
  assert.equal(dialog.open, true);
  assert.equal(dialogCancelClosed, false);

  // Once listbox is closed and guard expires, cancel closes the dialog
  const secondCancel = new window.Event('cancel', { cancelable: true });
  await act(async () => {
    dialog.dispatchEvent(secondCancel);
  });
  assert.equal(secondCancel.defaultPrevented, false);
  assert.equal(dialogCancelClosed, true);
});

test('Home and End keep default caret behavior when searchbox is focused', async () => {
  await mount(
    h(ControlledCombobox, {
      label: 'Danh mục',
      searchable: true,
      initial: '1',
      options: [
        { value: '1', label: 'Bo mạch chủ' },
        { value: '2', label: 'Bộ vi xử lý' },
        { value: '3', label: 'Card đồ họa' },
      ],
    }),
  );

  const trigger = document.querySelector('button[role="combobox"]');
  await click(trigger);
  const searchInput = document.querySelector('input[role="searchbox"]');
  assert.ok(searchInput);
  assert.equal(document.activeElement, searchInput);

  await pressKey(searchInput, 'ArrowDown');
  const activeBefore = searchInput.getAttribute('aria-activedescendant');
  assert.equal(document.getElementById(activeBefore)?.textContent.trim(), 'Bộ vi xử lý');

  const homeEvent = await pressKey(searchInput, 'Home');
  assert.equal(homeEvent.defaultPrevented, false);
  assert.equal(searchInput.getAttribute('aria-activedescendant'), activeBefore);

  const endEvent = await pressKey(searchInput, 'End');
  assert.equal(endEvent.defaultPrevented, false);
  assert.equal(searchInput.getAttribute('aria-activedescendant'), activeBefore);
});

test('clicking outside closes listbox without returning focus to trigger', async () => {
  await mount(
    h('div', null,
      h(ControlledCombobox, {
        label: 'Trạng thái',
        initial: 'a',
        options: [
          { value: 'a', label: 'Đang bật' },
          { value: 'b', label: 'Đã tắt' },
        ],
      }),
      h('button', { type: 'button', id: 'outside-btn' }, 'Bên ngoài'),
    ),
  );

  const trigger = document.querySelector('button[role="combobox"]');
  const outsideBtn = document.getElementById('outside-btn');
  await click(trigger);
  assert.ok(document.querySelector('[role="listbox"]'));

  await act(async () => {
    outsideBtn.focus();
    outsideBtn.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
    outsideBtn.click();
  });

  assert.equal(document.querySelector('[role="listbox"]'), null);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, outsideBtn);
});

test('pressing Enter while listbox is open never submits enclosing form', async () => {
  let submits = 0;

  await mount(
    h('form', {
      onSubmit: event => {
        event.preventDefault();
        submits += 1;
      },
    },
    h(ControlledCombobox, {
      label: 'Loại',
      initial: 'a',
      options: [
        { value: 'a', label: 'Phần trăm' },
        { value: 'b', label: 'Cố định' },
      ],
    }),
    h(ControlledCombobox, {
      label: 'Danh mục',
      searchable: true,
      initial: '',
      options: [
        { value: '', label: 'Tất cả' },
        { value: '1', label: 'Phụ kiện' },
      ],
    }),
    h('button', { type: 'submit' }, 'Gửi')),
  );

  const [plainTrigger, searchTrigger] = [...document.querySelectorAll('button[role="combobox"]')];

  await click(plainTrigger);
  await pressKey(plainTrigger, 'ArrowDown');
  await pressKey(plainTrigger, 'Enter');
  assert.equal(plainTrigger.textContent.trim(), 'Cố định');
  assert.equal(submits, 0);

  await click(searchTrigger);
  const searchInput = document.querySelector('input[placeholder="Tìm..."]');
  await setInputValue(searchInput, 'khong khop');
  await pressKey(searchInput, 'Enter');
  assert.equal(submits, 0);

  await setInputValue(searchInput, 'phu');
  await pressKey(searchInput, 'Enter');
  assert.equal(searchTrigger.textContent.trim(), 'Phụ kiện');
  assert.equal(submits, 0);
});

test('required prop marks form invalid when empty, valid when selected, sets aria-required, and redirects focus to trigger', async () => {
  await mount(
    h('div', null,
      h('form', { id: 'required-form' },
        h(ControlledCombobox, {
          label: 'Danh mục',
          initial: '',
          required: true,
          options: [
            { value: '', label: 'Chọn danh mục' },
            { value: '10', label: 'CPU' },
            { value: '20', label: 'GPU' },
          ],
        }),
      ),
      h('form', { id: 'optional-form' },
        h(ControlledCombobox, {
          label: 'Ghi chú',
          initial: '',
          options: [
            { value: '', label: 'Tất cả' },
            { value: 'a', label: 'Một' },
          ],
        }),
      ),
    ),
  );

  const optionalForm = document.getElementById('optional-form');
  const optionalTrigger = optionalForm.querySelector('button[role="combobox"]');
  assert.equal(optionalTrigger.getAttribute('aria-required'), null);
  assert.equal(optionalForm.querySelector('input'), null);
  assert.equal(optionalForm.checkValidity(), true);

  const requiredForm = document.getElementById('required-form');
  const trigger = requiredForm.querySelector('button[role="combobox"]');
  assert.equal(trigger.getAttribute('aria-required'), 'true');

  const hiddenInput = requiredForm.querySelector('input[required]');
  assert.ok(hiddenInput);
  assert.equal(hiddenInput.tabIndex, -1);
  assert.equal(hiddenInput.getAttribute('aria-hidden'), 'true');
  assert.equal(hiddenInput.readOnly, false);
  assert.ok(hiddenInput.classList.contains('sr-only'));
  assert.equal(hiddenInput.value, '');
  assert.equal(requiredForm.checkValidity(), false);

  await act(async () => {
    hiddenInput.focus();
  });
  assert.equal(document.activeElement, trigger);

  await click(trigger);
  const cpuOption = [...requiredForm.querySelectorAll('[role="option"]')]
    .find(el => el.textContent.trim() === 'CPU');
  assert.ok(cpuOption);
  await click(cpuOption);

  assert.equal(hiddenInput.value, '10');
  assert.equal(requiredForm.checkValidity(), true);

  await click(trigger);
  const emptyOption = [...requiredForm.querySelectorAll('[role="option"]')]
    .find(el => el.textContent.trim() === 'Chọn danh mục');
  assert.ok(emptyOption);
  await click(emptyOption);

  assert.equal(hiddenInput.value, '');
  assert.equal(requiredForm.checkValidity(), false);
});
