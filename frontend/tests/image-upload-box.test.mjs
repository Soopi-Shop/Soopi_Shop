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

test('reports busy state, shows specific upload errors, preserves selected files on failure, and allows retry', async () => {
  const busyEvents = [];
  const uploadedResults = [];
  let attempt = 0;
  let rejectFirst;
  let resolveRetry;

  const onUpload = () => {
    attempt += 1;
    if (attempt === 1) {
      return new Promise((_, reject) => {
        rejectFirst = reject;
      });
    }
    if (attempt === 2) {
      return Promise.reject({
        isAxiosError: true,
        response: {
          status: 503,
          data: { error: { code: 'MEDIA_STORAGE_UNAVAILABLE', message: 'Dịch vụ lưu trữ ảnh đang bảo trì.' } },
        },
      });
    }
    return new Promise((resolve) => {
      resolveRetry = resolve;
    });
  };

  await act(async () => {
    root.render(
      h(ImageUploadBox, {
        onBusyChange: (busy) => busyEvents.push(busy),
        onUpload,
        onUploaded: (urls) => uploadedResults.push(urls),
      }),
    );
  });

  const fileInput = document.querySelector('input[type="file"]');
  assert.ok(fileInput);
  const fileA = new window.File(['a'], 'alpha.png', { type: 'image/png' });
  const fileB = new window.File(['b'], 'beta.webp', { type: 'image/webp' });
  await act(async () => {
    Object.defineProperty(fileInput, 'files', { value: [fileA, fileB], configurable: true });
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.equal(document.querySelectorAll('li').length, 2);

  await act(async () => {
    button('Tải ảnh lên')?.click();
  });
  assert.deepEqual(busyEvents, [true]);

  await act(async () => {
    rejectFirst(new Error('Tối đa 50 ảnh cho mỗi sản phẩm, chỉ còn thêm được 1 ảnh.'));
  });
  assert.deepEqual(busyEvents, [true, false]);
  assert.equal(
    document.querySelector('[role="alert"]')?.textContent?.trim(),
    'Tối đa 50 ảnh cho mỗi sản phẩm, chỉ còn thêm được 1 ảnh.',
  );
  assert.equal(document.querySelectorAll('li').length, 2);
  assert.equal(revokedUrls.length, 0);

  await act(async () => {
    button('Tải ảnh lên')?.click();
  });
  assert.deepEqual(busyEvents, [true, false, true, false]);
  assert.equal(
    document.querySelector('[role="alert"]')?.textContent?.trim(),
    'Dịch vụ lưu trữ ảnh đang bảo trì.',
  );
  assert.equal(document.querySelectorAll('li').length, 2);
  assert.equal(revokedUrls.length, 0);

  await act(async () => {
    button('Tải ảnh lên')?.click();
  });
  assert.deepEqual(busyEvents, [true, false, true, false, true]);

  await act(async () => {
    resolveRetry(['https://cdn.example.com/a.png', 'https://cdn.example.com/b.webp']);
  });
  assert.deepEqual(busyEvents, [true, false, true, false, true, false]);
  assert.equal(document.querySelector('[role="alert"]'), null);
  assert.equal(document.querySelectorAll('li').length, 0);
  assert.deepEqual(revokedUrls, ['blob:https://localhost/preview-1', 'blob:https://localhost/preview-2']);
  assert.deepEqual(uploadedResults, [['https://cdn.example.com/a.png', 'https://cdn.example.com/b.webp']]);
});

test('reports pending file count changes without duplicate calls, including remove, upload, replace, and unmount', async () => {
  const pendingEvents = [];
  let resolveUpload;
  const onUpload = () => new Promise((resolve) => {
    resolveUpload = resolve;
  });

  await act(async () => {
    root.render(
      h(ImageUploadBox, {
        multiple: true,
        onPendingChange: (count) => pendingEvents.push(count),
        onUpload,
      }),
    );
  });
  assert.deepEqual(pendingEvents, []);

  const fileInput = document.querySelector('input[type="file"]');
  assert.ok(fileInput);

  // Invalid file does not change count
  const gifFile = new window.File(['gif'], 'bad.gif', { type: 'image/gif' });
  await act(async () => {
    Object.defineProperty(fileInput, 'files', { value: [gifFile], configurable: true });
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.deepEqual(pendingEvents, []);

  // Select 2 valid files -> 2
  const f1 = new window.File(['1'], 'one.png', { type: 'image/png' });
  const f2 = new window.File(['2'], 'two.webp', { type: 'image/webp' });
  await act(async () => {
    Object.defineProperty(fileInput, 'files', { value: [f1, f2], configurable: true });
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.deepEqual(pendingEvents, [2]);

  // Remove 1 -> 1, remove last -> 0
  await act(async () => {
    document.querySelectorAll('li button')[0]?.click();
  });
  assert.deepEqual(pendingEvents, [2, 1]);
  await act(async () => {
    document.querySelectorAll('li button')[0]?.click();
  });
  assert.deepEqual(pendingEvents, [2, 1, 0]);

  // Select 1 and upload -> 1 then 0
  const f3 = new window.File(['3'], 'three.png', { type: 'image/png' });
  await act(async () => {
    Object.defineProperty(fileInput, 'files', { value: [f3], configurable: true });
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.deepEqual(pendingEvents, [2, 1, 0, 1]);

  await act(async () => {
    button('Tải ảnh lên')?.click();
  });
  await act(async () => {
    resolveUpload(['https://cdn.example.com/three.png']);
  });
  assert.deepEqual(pendingEvents, [2, 1, 0, 1, 0]);

  // Unmount when count is already 0 does not emit 0 again
  await act(async () => {
    root.unmount();
  });
  assert.deepEqual(pendingEvents, [2, 1, 0, 1, 0]);

  // Single-file mode: replacing file does not duplicate count=1, unmount while pending emits 0
  root = createRoot(document.getElementById('root'));
  const singleEvents = [];
  await act(async () => {
    root.render(
      h(ImageUploadBox, {
        multiple: false,
        onPendingChange: (count) => singleEvents.push(count),
      }),
    );
  });
  const singleInput = document.querySelector('input[type="file"]');
  assert.ok(singleInput);
  await act(async () => {
    Object.defineProperty(singleInput, 'files', { value: [f1], configurable: true });
    singleInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await act(async () => {
    Object.defineProperty(singleInput, 'files', { value: [f2], configurable: true });
    singleInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.deepEqual(singleEvents, [1]);

  await act(async () => {
    root.unmount();
  });
  assert.deepEqual(singleEvents, [1, 0]);
});
