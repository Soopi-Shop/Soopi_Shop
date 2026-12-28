import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement as h, useState } from 'react';
import { createServer } from 'vite';

let dom;
let server;
let createRoot;
let root;
let moneyMod;
let formatMoneyInput;
let formatTypedMoneyInput;
let parseMoneyInput;
let computeMoneyCaret;
let MoneyInput;

const setInputValue = async (el, value) => {
  assert.ok(el);
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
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
  moneyMod = await server.ssrLoadModule('/src/lib/moneyInput.ts');
  ({ formatMoneyInput, formatTypedMoneyInput, parseMoneyInput, computeMoneyCaret } = moneyMod);
  ({ MoneyInput } = await server.ssrLoadModule('/src/components/MoneyInput.tsx'));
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

test('formats integer money values in Vietnamese dot-grouped format', () => {
  assert.equal('MAX_MONEY_FRACTION_DIGITS' in moneyMod, false);
  assert.equal(formatMoneyInput(7990000), '7.990.000');
  assert.equal(formatMoneyInput('7990000'), '7.990.000');
  assert.equal(formatMoneyInput(0), '0');
  assert.equal(formatMoneyInput('007'), '7');
  assert.equal(formatMoneyInput('000'), '0');
  assert.equal(parseMoneyInput('7.990.000'), 7990000);
  assert.equal(parseMoneyInput('0'), 0);
  assert.equal(formatMoneyInput('100.123'), '100.123');
  assert.equal(parseMoneyInput('100.123'), 100123);
});

test('parses pasted values with dots, commas, trailing comma decimals, and currency symbols as VND integers', () => {
  assert.equal(formatMoneyInput('7,990,000 ₫'), '7.990.000');
  assert.equal(parseMoneyInput('7,990,000 ₫'), 7990000);
  assert.equal(formatMoneyInput('1,500,000'), '1.500.000');
  assert.equal(parseMoneyInput('1,500,000'), 1500000);
  assert.equal(formatMoneyInput('7.990.000'), '7.990.000');
  assert.equal(parseMoneyInput('7.990.000'), 7990000);
  assert.equal(parseMoneyInput('7.990.000 VNĐ'), 7990000);
  assert.equal(formatMoneyInput('12,345'), '12.345');
  assert.equal(parseMoneyInput('12,345'), 12345);
  assert.equal(formatMoneyInput('7.990.00'), '799.000');
  assert.equal(parseMoneyInput('7.990.00'), 799000);
  assert.equal(formatMoneyInput('1.500.000,00'), '1.500.000');
  assert.equal(parseMoneyInput('1.500.000,00'), 1500000);
  assert.equal(formatMoneyInput('1.500.000,00 ₫'), '1.500.000');
  assert.equal(parseMoneyInput('1.500.000,00 ₫'), 1500000);
  assert.equal(formatMoneyInput('1.234,5'), '1.234');
  assert.equal(parseMoneyInput('1.234,5'), 1234);
  assert.equal(formatMoneyInput('1.234,56'), '1.234');
  assert.equal(parseMoneyInput('1.234,56'), 1234);
  assert.equal(formatMoneyInput('0,5'), '0');
  assert.equal(parseMoneyInput('0,5'), 0);
});

test('rounds numeric and JS-style dot decimal inputs to integer VND', () => {
  assert.equal(formatMoneyInput(1234.5), '1.235');
  assert.equal(parseMoneyInput(1234.5), 1235);
  assert.equal(formatMoneyInput(1234.4), '1.234');
  assert.equal(parseMoneyInput(1234.4), 1234);
  assert.equal(formatMoneyInput(1234.56), '1.235');
  assert.equal(parseMoneyInput(1234.56), 1235);
  assert.equal(formatMoneyInput(1234.569), '1.235');
  assert.equal(parseMoneyInput(1234.569), 1235);
  assert.equal(formatMoneyInput('1234.5'), '1.235');
  assert.equal(parseMoneyInput('1234.5'), 1235);
  assert.equal(formatMoneyInput('1234.56'), '1.235');
  assert.equal(parseMoneyInput('1234.56'), 1235);
  assert.equal(formatMoneyInput('100.49'), '100');
  assert.equal(parseMoneyInput('100.49'), 100);
  assert.equal(formatMoneyInput('100.50'), '101');
  assert.equal(parseMoneyInput('100.50'), 101);
});

test('returns empty string for blank, non-numeric, non-finite, or negative inputs', () => {
  assert.equal(formatMoneyInput(''), '');
  assert.equal(formatMoneyInput('   '), '');
  assert.equal(formatMoneyInput('abc ₫'), '');
  assert.equal(formatMoneyInput(null), '');
  assert.equal(formatMoneyInput(undefined), '');
  assert.equal(formatMoneyInput(-500), '');
  assert.equal(formatMoneyInput(Number.NaN), '');
  assert.equal(formatMoneyInput(Number.POSITIVE_INFINITY), '');
  assert.equal(formatMoneyInput(Number.NEGATIVE_INFINITY), '');
  assert.equal(formatMoneyInput('-50000'), '');
  assert.equal(formatMoneyInput('  -50000'), '');
  assert.equal(formatMoneyInput('-100.5'), '');
  assert.equal(parseMoneyInput(''), '');
  assert.equal(parseMoneyInput('   '), '');
  assert.equal(parseMoneyInput('abc'), '');
  assert.equal(parseMoneyInput(null), '');
  assert.equal(parseMoneyInput(-500), '');
  assert.equal(parseMoneyInput(Number.NaN), '');
  assert.equal(parseMoneyInput(Number.POSITIVE_INFINITY), '');
  assert.equal(parseMoneyInput('-50000'), '');
  assert.equal(parseMoneyInput('  -50000'), '');
});

test('caps integer part at 12 digits', () => {
  assert.equal(formatMoneyInput('123456789012345'), '123.456.789.012');
  assert.equal(parseMoneyInput('123456789012345'), 123456789012);
  assert.equal(formatMoneyInput(123456789012345), '123.456.789.012');
  assert.equal(parseMoneyInput(123456789012345), 123456789012);
});

test('keeps caret position when editing integers and strips trailing comma', () => {
  assert.equal(computeMoneyCaret('7.9590.000', 4, '79.590.000'), 4);
  assert.equal(computeMoneyCaret('79.90.000', 3, '7.990.000'), 3);
  assert.equal(computeMoneyCaret('100,', 4, '100'), 3);
  assert.equal(formatMoneyInput('100,'), '100');
  assert.equal(parseMoneyInput('100,'), 100);
});

test('MoneyInput keeps inputMode numeric, strips trailing comma so next digit appends to integer, and preserves formatted 100.123', async () => {
  const history = [];

  function Harness({ initial = '' }) {
    const [val, setVal] = useState(initial);
    return h(MoneyInput, {
      'aria-label': 'Giá tiền',
      value: val,
      onChange: (raw, formatted) => {
        history.push({ raw, formatted });
        setVal(raw);
      },
    });
  }

  await act(async () => {
    root.render(h(Harness, { initial: '100.123' }));
  });
  const input = document.querySelector('input[aria-label="Giá tiền"]');
  assert.ok(input);
  assert.equal(input.getAttribute('inputmode'), 'numeric');
  assert.equal(input.value, '100.123');

  await setInputValue(input, '100,');
  assert.equal(input.value, '100');
  assert.deepEqual(history.at(-1), { raw: '100', formatted: '100' });

  await setInputValue(input, `${input.value}5`);
  assert.equal(input.value, '1.005');
  assert.deepEqual(history.at(-1), { raw: '1005', formatted: '1.005' });
});

test('formatTypedMoneyInput treats dots as thousands separators while formatMoneyInput keeps API dot decimals', () => {
  assert.equal(formatTypedMoneyInput('100.00'), '10.000');
  assert.equal(formatTypedMoneyInput('25.50'), '2.550');
  assert.equal(formatTypedMoneyInput('1.20'), '120');
  assert.equal(formatTypedMoneyInput('1.2'), '12');
  assert.equal(formatTypedMoneyInput('1.500.000,00'), '1.500.000');
  assert.equal(formatTypedMoneyInput('-50000'), '');
  assert.equal(formatMoneyInput('500000.00'), '500.000');
});

test('MoneyInput handles repeated Backspace on 4-6 digit and API decimal values without dropping digits', async () => {
  const history = [];

  function Harness({ initial = '' }) {
    const [val, setVal] = useState(initial);
    return h(MoneyInput, {
      'aria-label': 'Giá tiền',
      value: val,
      onChange: (raw, formatted) => {
        history.push({ raw, formatted });
        setVal(raw);
      },
    });
  }

  const mountWith = async (initial) => {
    await act(async () => {
      root.render(h(Harness, { key: initial, initial }));
    });
    const input = document.querySelector('input[aria-label="Giá tiền"]');
    assert.ok(input);
    return input;
  };

  let input = await mountWith('100000');
  assert.equal(input.value, '100.000');
  for (const expected of [
    { formatted: '10.000', raw: '10000' },
    { formatted: '1.000', raw: '1000' },
    { formatted: '100', raw: '100' },
    { formatted: '10', raw: '10' },
    { formatted: '1', raw: '1' },
    { formatted: '', raw: '' },
  ]) {
    await setInputValue(input, input.value.slice(0, -1));
    assert.equal(input.value, expected.formatted);
    assert.deepEqual(history.at(-1), expected);
  }

  input = await mountWith('25500');
  assert.equal(input.value, '25.500');
  await setInputValue(input, input.value.slice(0, -1));
  assert.equal(input.value, '2.550');
  assert.deepEqual(history.at(-1), { raw: '2550', formatted: '2.550' });

  input = await mountWith('1200');
  assert.equal(input.value, '1.200');
  await setInputValue(input, input.value.slice(0, -1));
  assert.equal(input.value, '120');
  assert.deepEqual(history.at(-1), { raw: '120', formatted: '120' });

  input = await mountWith('500000.00');
  assert.equal(input.value, '500.000');
  await setInputValue(input, input.value.slice(0, -1));
  assert.equal(input.value, '50.000');
  assert.deepEqual(history.at(-1), { raw: '50000', formatted: '50.000' });
});
