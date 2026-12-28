import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { createServer } from 'vite';

let dom;
let server;
let createRoot;
let root;
let RecordForm;

const click = async (el) => {
  assert.ok(el);
  await act(async () => {
    el.click();
  });
};

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173' });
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
  ({ RecordForm } = await server.ssrLoadModule('/src/components/CatalogControls.tsx'));
});

beforeEach(() => {
  root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
});

after(async () => {
  await server?.close();
  dom?.window.close();
});

test('RecordForm shows placeholder for unmatched required select, blocks submit, and submits exact selected value', async () => {
  const saved = [];
  const changes = [];
  const fields = [
    {
      name: 'dataType',
      label: 'Kiểu dữ liệu',
      type: 'select',
      required: true,
      options: [
        { value: 'TEXT', label: 'Chữ' },
        { value: 'NUMBER', label: 'Số' },
      ],
    },
  ];

  await act(async () => {
    root.render(
      h(RecordForm, {
        title: 'Thêm thông số',
        fields,
        initial: { dataType: '' },
        busy: false,
        onChange: (values) => changes.push(values),
        onSave: (values) => saved.push(values),
      }),
    );
  });

  const form = document.querySelector('form');
  const trigger = form?.querySelector('button[role="combobox"]');
  assert.ok(form && trigger);

  // Displays placeholder rather than borrowing first option ("Chữ"), and does not auto-write a default
  assert.equal(trigger.textContent?.trim(), 'Chọn kiểu dữ liệu');
  assert.equal(changes.length, 0);
  assert.equal(form.checkValidity(), false);

  const submitBtn = form.querySelector('button[type="submit"]');
  await click(submitBtn);
  assert.equal(saved.length, 0);

  await act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  assert.equal(saved.length, 0);

  // Selecting an option aligns display and submitted payload
  await click(trigger);
  const numberOption = [...document.querySelectorAll('[role="option"]')]
    .find((el) => el.textContent?.trim() === 'Số');
  await click(numberOption);

  assert.equal(trigger.textContent?.trim(), 'Số');
  assert.equal(form.checkValidity(), true);
  await click(submitBtn);
  assert.deepEqual(saved, [{ dataType: 'NUMBER' }]);
});

test('RecordForm optional select displays placeholder for unmatched value without mutating form state', async () => {
  const saved = [];
  const fields = [
    {
      name: 'status',
      label: 'Trạng thái',
      type: 'select',
      options: [
        { value: 'ACTIVE', label: 'Đang bán' },
        { value: 'INACTIVE', label: 'Đã ẩn' },
      ],
    },
  ];

  await act(async () => {
    root.render(
      h(RecordForm, {
        title: 'Biểu mẫu',
        fields,
        initial: { status: '' },
        busy: false,
        onSave: (values) => saved.push(values),
      }),
    );
  });

  const form = document.querySelector('form');
  const trigger = form?.querySelector('button[role="combobox"]');
  const submitBtn = form?.querySelector('button[type="submit"]');
  assert.ok(form && trigger && submitBtn);

  assert.equal(trigger.textContent?.trim(), 'Chọn trạng thái');
  await click(submitBtn);
  assert.deepEqual(saved, [{ status: '' }]);

  await click(trigger);
  const activeOption = [...document.querySelectorAll('[role="option"]')]
    .find((el) => el.textContent?.trim() === 'Đang bán');
  await click(activeOption);

  assert.equal(trigger.textContent?.trim(), 'Đang bán');
  await click(submitBtn);
  assert.deepEqual(saved, [{ status: '' }, { status: 'ACTIVE' }]);
});

test('RecordForm preserves formatted VND string 100.123 as integer 100123', async () => {
  const saved = [];
  const fields = [
    { name: 'price', label: 'Giá bán', type: 'money', required: true },
  ];

  await act(async () => {
    root.render(
      h(RecordForm, {
        title: 'Giá',
        fields,
        initial: { price: 100123 },
        busy: false,
        onSave: (values) => saved.push(values),
      }),
    );
  });

  const input = document.querySelector('input[type="text"]');
  assert.ok(input);
  assert.equal(input.value, '100.123');

  const submitBtn = document.querySelector('button[type="submit"]');
  await click(submitBtn);
  assert.deepEqual(saved, [{ price: 100123 }]);
});

test('RecordForm supports ReactNode and render-prop extra with latest-value setValue and actionsDisabled', async () => {
  const saved = [];
  const changes = [];
  let capturedSetValue;
  const fields = [
    { name: 'name', label: 'Tên', required: true },
    { name: 'slug', label: 'Đường dẫn', required: true },
    { name: 'logoUrl', label: 'Địa chỉ logo', type: 'url', nullable: true },
  ];

  // ReactNode extra still renders as before
  await act(async () => {
    root.render(
      h(RecordForm, {
        title: 'Thương hiệu',
        fields,
        initial: { name: '', slug: '', logoUrl: '' },
        busy: false,
        extra: h('p', { 'data-testid': 'node-extra' }, 'Nội dung bổ sung'),
        onSave: (values) => saved.push(values),
      }),
    );
  });
  assert.equal(document.querySelector('[data-testid="node-extra"]')?.textContent, 'Nội dung bổ sung');

  // Function extra with setValue and actionsDisabled
  const renderForm = (actionsDisabled) =>
    h(RecordForm, {
      title: 'Thương hiệu',
      fields,
      initial: { name: '', slug: '', logoUrl: '' },
      busy: false,
      actionsDisabled,
      onCancel: () => {},
      onChange: (values) => changes.push(values),
      onSave: (values) => saved.push(values),
      extra: ({ setValue }) => {
        capturedSetValue = setValue;
        return h('p', { 'data-testid': 'fn-extra' }, 'Vùng tải logo');
      },
    });

  await act(async () => {
    root.render(renderForm(true));
  });
  assert.equal(document.querySelector('[data-testid="fn-extra"]')?.textContent, 'Vùng tải logo');

  const form = document.querySelector('form');
  const submitBtn = form.querySelector('button[type="submit"]');
  const cancelBtn = [...form.querySelectorAll('button')].find((el) => el.textContent?.trim() === 'Hủy');
  const inputs = [...form.querySelectorAll('input')];
  assert.equal(submitBtn.disabled, true);
  assert.equal(cancelBtn.disabled, true);
  assert.equal(inputs[0].disabled, false);

  // Capture setValue before user types
  const staleSetValue = capturedSetValue;
  const setInput = async (el, val) => {
    await act(async () => {
      const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
      desc.set.call(el, val);
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
  };
  await setInput(inputs[0], 'Cooler Master');
  await setInput(inputs[1], 'cooler-master');

  // Form submit blocked while actionsDisabled is true
  await act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  assert.equal(saved.length, 0);

  // Invoking earlier-captured setValue preserves latest name and slug
  await act(async () => {
    staleSetValue('logoUrl', 'https://cdn.example.com/cm.png');
  });
  assert.equal(inputs[0].value, 'Cooler Master');
  assert.equal(inputs[1].value, 'cooler-master');
  assert.equal(inputs[2].value, 'https://cdn.example.com/cm.png');
  assert.deepEqual(changes[changes.length - 1], {
    name: 'Cooler Master',
    slug: 'cooler-master',
    logoUrl: 'https://cdn.example.com/cm.png',
  });

  // Unlock actions and submit
  await act(async () => {
    root.render(renderForm(false));
  });
  assert.equal(submitBtn.disabled, false);
  assert.equal(cancelBtn.disabled, false);
  await click(submitBtn);
  assert.deepEqual(saved, [{
    name: 'Cooler Master',
    slug: 'cooler-master',
    logoUrl: 'https://cdn.example.com/cm.png',
  }]);
});
