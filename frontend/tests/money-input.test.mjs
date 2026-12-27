import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

let server;
let formatMoneyInput;
let parseMoneyInput;
let computeMoneyCaret;

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  ({ formatMoneyInput, parseMoneyInput, computeMoneyCaret } = await server.ssrLoadModule('/src/lib/moneyInput.ts'));
});

after(async () => {
  await server?.close();
});

test('formats integer money values in Vietnamese dot-grouped format', () => {
  assert.equal(formatMoneyInput(7990000), '7.990.000');
  assert.equal(formatMoneyInput('7990000'), '7.990.000');
  assert.equal(formatMoneyInput(0), '0');
  assert.equal(formatMoneyInput('007'), '7');
  assert.equal(formatMoneyInput('000'), '0');
  assert.equal(parseMoneyInput('7.990.000'), 7990000);
  assert.equal(parseMoneyInput('0'), 0);
});

test('parses pasted values with dots, commas, and currency symbols consistently', () => {
  assert.equal(formatMoneyInput('7,990,000 ₫'), '7.990.000');
  assert.equal(parseMoneyInput('7,990,000 ₫'), 7990000);
  assert.equal(formatMoneyInput('7.990.000'), '7.990.000');
  assert.equal(parseMoneyInput('7.990.000'), 7990000);
  assert.equal(parseMoneyInput('7.990.000 VNĐ'), 7990000);
  assert.equal(formatMoneyInput('12,345'), '12.345');
  assert.equal(parseMoneyInput('12,345'), 12345);
  assert.equal(formatMoneyInput('7.990.00'), '799.000');
  assert.equal(parseMoneyInput('7.990.00'), 799000);
});

test('preserves fractional values up to 2 decimal digits without silent rounding', () => {
  assert.equal(formatMoneyInput(1234.5), '1.234,5');
  assert.equal(parseMoneyInput('1.234,5'), 1234.5);
  assert.equal(formatMoneyInput(1234.56), '1.234,56');
  assert.equal(parseMoneyInput('1.234,56'), 1234.56);
  assert.equal(parseMoneyInput('1.234,50'), 1234.5);
  assert.equal(formatMoneyInput('0,5'), '0,5');
  assert.equal(parseMoneyInput('0,5'), 0.5);
  assert.equal(formatMoneyInput(1234.569), '1.234,56');
  assert.equal(parseMoneyInput(1234.569), 1234.56);
});

test('returns empty string for blank, non-numeric, or negative number inputs', () => {
  assert.equal(formatMoneyInput(''), '');
  assert.equal(formatMoneyInput('   '), '');
  assert.equal(formatMoneyInput('abc ₫'), '');
  assert.equal(formatMoneyInput(null), '');
  assert.equal(formatMoneyInput(undefined), '');
  assert.equal(formatMoneyInput(-500), '');
  assert.equal(parseMoneyInput(''), '');
  assert.equal(parseMoneyInput('   '), '');
  assert.equal(parseMoneyInput('abc'), '');
  assert.equal(parseMoneyInput(null), '');
  assert.equal(parseMoneyInput(-500), '');
  assert.equal(formatMoneyInput('-50000'), '50.000');
  assert.equal(parseMoneyInput('-50000'), 50000);
});

test('caps integer part at 12 digits', () => {
  assert.equal(formatMoneyInput('123456789012345'), '123.456.789.012');
  assert.equal(parseMoneyInput('123456789012345'), 123456789012);
  assert.equal(formatMoneyInput(123456789012345), '123.456.789.012');
  assert.equal(parseMoneyInput(123456789012345), 123456789012);
});

test('keeps caret position when editing in the middle', () => {
  assert.equal(computeMoneyCaret('7.9590.000', 4, '79.590.000'), 4);
  assert.equal(computeMoneyCaret('79.90.000', 3, '7.990.000'), 3);
  assert.equal(computeMoneyCaret('1.2934,5', 4, '12.934,5'), 4);
});
