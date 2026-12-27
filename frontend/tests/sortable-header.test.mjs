import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { act, createElement as h, useState } from 'react';

let dom, server, createRoot, root, SortableHeader;

const click = async (el) => {
  assert.ok(el);
  await act(async () => {
    el.click();
  });
};

function Harness({ initialSort = '', columns }) {
  const [sort, setSort] = useState(initialSort);
  return h(
    'table',
    null,
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        ...columns.map((col) =>
          h(SortableHeader, {
            key: col.field,
            ...col,
            currentSort: sort,
            onSort: (next) => {
              setSort(next);
              col.onSortSpy?.(next);
            },
          }),
        ),
      ),
    ),
  );
}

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
  ({ SortableHeader } = await server.ssrLoadModule('/src/components/SortableHeader.tsx'));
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

test('cycles defaultDirection -> reverse -> clear and updates aria-sort and icon color', async () => {
  const events = [];
  await act(async () => {
    root.render(
      h(Harness, {
        initialSort: '',
        columns: [
          { label: 'Sản phẩm', field: 'name', defaultDirection: 'asc', align: 'left', onSortSpy: (s) => events.push(s) },
          { label: 'Giá bán', field: 'price', defaultDirection: 'desc', align: 'right', onSortSpy: (s) => events.push(s) },
        ],
      }),
    );
  });

  const [nameTh, priceTh] = [...document.querySelectorAll('th')];
  const nameBtn = nameTh.querySelector('button[type="button"]');
  const priceBtn = priceTh.querySelector('button[type="button"]');

  assert.equal(nameTh.getAttribute('aria-sort'), 'none');
  assert.equal(priceTh.getAttribute('aria-sort'), 'none');
  assert.ok(nameBtn.querySelector('svg')?.getAttribute('class')?.includes('text-zinc-300'));
  assert.ok(priceBtn.className.includes('flex-row-reverse'));
  assert.ok(nameBtn.className.includes('focus-visible:outline-2'));

  // Name: asc -> desc -> ''
  await click(nameBtn);
  assert.equal(nameTh.getAttribute('aria-sort'), 'ascending');
  assert.ok(nameBtn.querySelector('svg')?.getAttribute('class')?.includes('text-zinc-900'));

  await click(nameBtn);
  assert.equal(nameTh.getAttribute('aria-sort'), 'descending');

  await click(nameBtn);
  assert.equal(nameTh.getAttribute('aria-sort'), 'none');
  assert.ok(nameBtn.querySelector('svg')?.getAttribute('class')?.includes('text-zinc-300'));

  // Price: desc -> asc -> ''
  await click(priceBtn);
  assert.equal(priceTh.getAttribute('aria-sort'), 'descending');
  await click(priceBtn);
  assert.equal(priceTh.getAttribute('aria-sort'), 'ascending');
  await click(priceBtn);
  assert.equal(priceTh.getAttribute('aria-sort'), 'none');

  assert.deepEqual(events, ['name,asc', 'name,desc', '', 'price,desc', 'price,asc', '']);
});

test('allowClear=false toggles strictly between desc and asc without clearing', async () => {
  const events = [];
  await act(async () => {
    root.render(
      h(Harness, {
        initialSort: 'createdAt,desc',
        columns: [
          {
            label: 'Ngày',
            field: 'createdAt',
            defaultDirection: 'desc',
            allowClear: false,
            onSortSpy: (s) => events.push(s),
          },
        ],
      }),
    );
  });

  const dateTh = document.querySelector('th');
  const dateBtn = dateTh.querySelector('button[type="button"]');
  assert.equal(dateTh.getAttribute('aria-sort'), 'descending');

  await click(dateBtn);
  assert.equal(dateTh.getAttribute('aria-sort'), 'ascending');

  await click(dateBtn);
  assert.equal(dateTh.getAttribute('aria-sort'), 'descending');

  assert.deepEqual(events, ['createdAt,asc', 'createdAt,desc']);
});
