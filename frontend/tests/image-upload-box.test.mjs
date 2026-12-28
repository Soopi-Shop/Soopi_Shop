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
let ImageUploadBox;
let origCreateObjectURL;
let origRevokeObjectURL;
let createdUrls;
let revokedUrls;

const button = (label) =>
  [...document.querySelectorAll('button')].find((el) => el.textContent?.trim() === label);

const dispatchDragEvent = (target, type, files = []) => {
  const event = new window.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    configurable: true,
    value: { files },
  });
  target.dispatchEvent(event);
  return event;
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
  ({ ImageUploadBox } = await server.ssrLoadModule('/src/components/ImageUploadBox.tsx'));
});

beforeEach(() => {
  createdUrls = [];
  revokedUrls = [];
  origCreateObjectURL = URL.createObjectURL;
  origRevokeObjectURL = URL.revokeObjectURL;
  let seq = 0;
  URL.createObjectURL = () => {
    const url = `blob:https://localhost/preview-${++seq}`;
    createdUrls.push(url);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    revokedUrls.push(url);
  };
  root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  URL.createObjectURL = origCreateObjectURL;
  URL.revokeObjectURL = origRevokeObjectURL;
});

after(async () => {
  await server?.close();
  dom?.window.close();
});

test('ignores dragover, drop, and file input changes while onUpload is running without creating blob URLs', async () => {
  let resolveUpload;
  const uploadedResults = [];
  const onUpload = () => new Promise((resolve) => {
    resolveUpload = resolve;
  });

  await act(async () => {
    root.render(
      h(ImageUploadBox, {
        onUpload,
        onUploaded: (urls) => uploadedResults.push(urls),
      }),
    );
  });

  const fileInput = document.querySelector('input[type="file"]');
  const dropZone = fileInput?.parentElement;
  assert.ok(fileInput && dropZone);

  const firstFile = new window.File(['first'], 'first.png', { type: 'image/png' });
  await act(async () => {
    Object.defineProperty(fileInput, 'files', { value: [firstFile], configurable: true });
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.equal(createdUrls.length, 1);
  assert.match(document.body.textContent ?? '', /first\.png/);

  const uploadBtn = button('Tải ảnh lên');
  assert.ok(uploadBtn);
  await act(async () => {
    uploadBtn.click();
  });
  assert.ok(button('Đang tải ảnh lên...')?.disabled);

  let dragOverEvent;
  await act(async () => {
    dragOverEvent = dispatchDragEvent(dropZone, 'dragover');
  });
  assert.equal(dragOverEvent.defaultPrevented, true);
  assert.equal(dropZone.className.includes('bg-zinc-50'), false);

  const secondFile = new window.File(['second'], 'second.png', { type: 'image/png' });
  let dropEvent;
  await act(async () => {
    dropEvent = dispatchDragEvent(dropZone, 'drop', [secondFile]);
  });
  assert.equal(dropEvent.defaultPrevented, true);
  assert.equal(createdUrls.length, 1);
  assert.doesNotMatch(document.body.textContent ?? '', /second\.png/);

  const thirdFile = new window.File(['third'], 'third.webp', { type: 'image/webp' });
  await act(async () => {
    Object.defineProperty(fileInput, 'files', { value: [thirdFile], configurable: true });
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.equal(createdUrls.length, 1);
  assert.doesNotMatch(document.body.textContent ?? '', /third\.webp/);

  await act(async () => {
    resolveUpload(['https://example.com/first.png']);
  });
  assert.deepEqual(uploadedResults, [['https://example.com/first.png']]);
  assert.deepEqual(revokedUrls, ['blob:https://localhost/preview-1']);
  assert.doesNotMatch(document.body.textContent ?? '', /first\.png/);
});

test('ignores dragover and drop when disabled while still preventing default', async () => {
  await act(async () => {
    root.render(h(ImageUploadBox, { disabled: true }));
  });

  const fileInput = document.querySelector('input[type="file"]');
  const dropZone = fileInput?.parentElement;
  assert.ok(fileInput && dropZone);

  const pngFile = new window.File(['img'], 'disabled.png', { type: 'image/png' });
  let dragOverEvent;
  let dropEvent;
  await act(async () => {
    dragOverEvent = dispatchDragEvent(dropZone, 'dragover');
    dropEvent = dispatchDragEvent(dropZone, 'drop', [pngFile]);
  });

  assert.equal(dragOverEvent.defaultPrevented, true);
  assert.equal(dropEvent.defaultPrevented, true);
  assert.equal(dropZone.className.includes('bg-zinc-50'), false);
  assert.equal(createdUrls.length, 0);
  assert.doesNotMatch(document.body.textContent ?? '', /disabled\.png/);
});

test('rejects GIF and files larger than 5 MB, and accepts files of exactly 5 MB', async () => {
  await act(async () => {
    root.render(h(ImageUploadBox, {}));
  });

  const fileInput = document.querySelector('input[type="file"]');
  assert.ok(fileInput);

  const gifFile = new window.File(['gif'], 'anim.gif', { type: 'image/gif' });
  const overFiveMb = new window.File([new Uint8Array(5 * 1024 * 1024 + 1)], 'too-big.png', {
    type: 'image/png',
  });
  await act(async () => {
    Object.defineProperty(fileInput, 'files', { value: [gifFile, overFiveMb], configurable: true });
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });

  const alertEl = document.querySelector('[role="alert"]');
  assert.ok(alertEl);
  assert.match(alertEl.textContent ?? '', /anim\.gif: định dạng chưa hỗ trợ/);
  assert.match(alertEl.textContent ?? '', /too-big\.png: vượt quá giới hạn 5 MB\./);
  assert.equal(createdUrls.length, 0);
  assert.equal(document.querySelectorAll('li').length, 0);

  const exactFiveMb = new window.File([new Uint8Array(5 * 1024 * 1024)], 'exact-5mb.png', {
    type: 'image/png',
  });
  await act(async () => {
    Object.defineProperty(fileInput, 'files', { value: [exactFiveMb], configurable: true });
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });

  assert.equal(document.querySelector('[role="alert"]'), null);
  assert.equal(createdUrls.length, 1);
  assert.equal(document.querySelectorAll('li').length, 1);
  assert.match(document.body.textContent ?? '', /exact-5mb\.png/);
});
