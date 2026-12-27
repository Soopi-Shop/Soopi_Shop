export const MAX_MONEY_INTEGER_DIGITS = 12;
export const MAX_MONEY_FRACTION_DIGITS = 2;

function groupThousands(intDigits: string): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function normalizeIntDigits(rawDigits: string): string {
  if (!rawDigits) return '';
  const stripped = rawDigits.replace(/^0+(?=\d)/, '');
  return stripped.slice(0, MAX_MONEY_INTEGER_DIGITS);
}

/**
 * Tách phần nguyên và phần thập phân từ chuỗi tiền nhập vào.
 * Quy ước: dấu chấm (`.`) luôn là dấu phân tách hàng nghìn; dấu phẩy (`,`) chỉ là
 * dấu thập phân khi đứng sau ít nhất một chữ số và theo sau bởi đúng 1–2 chữ số ở cuối chuỗi.
 */
function extractMoneyParts(text: string): { intPart: string; fracPart: string } | null {
  const cleaned = text.replace(/[^0-9.,]/g, '');
  if (!cleaned) return null;

  const decimalMatch = /^([0-9.,]*\d),(\d{1,2})$/.exec(cleaned);
  if (decimalMatch) {
    const rawInt = decimalMatch[1].replace(/\D/g, '');
    const intPart = normalizeIntDigits(rawInt);
    if (!intPart) return null;
    return {
      intPart,
      fracPart: decimalMatch[2].slice(0, MAX_MONEY_FRACTION_DIGITS),
    };
  }

  const rawInt = cleaned.replace(/\D/g, '');
  const intPart = normalizeIntDigits(rawInt);
  if (!intPart) return null;
  return { intPart, fracPart: '' };
}

export function formatMoneyInput(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';

  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return '';
    const raw = String(value);
    const [rawInt, rawFrac = ''] = raw.includes('e') || raw.includes('E')
      ? value.toFixed(MAX_MONEY_FRACTION_DIGITS).split('.')
      : raw.split('.');
    const intPart = normalizeIntDigits(rawInt);
    if (!intPart) return '';
    const fracPart = rawFrac.slice(0, MAX_MONEY_FRACTION_DIGITS).replace(/0+$/, '');
    return fracPart ? `${groupThousands(intPart)},${fracPart}` : groupThousands(intPart);
  }

  const parts = extractMoneyParts(value);
  if (!parts) return '';
  return parts.fracPart
    ? `${groupThousands(parts.intPart)},${parts.fracPart}`
    : groupThousands(parts.intPart);
}

export function parseMoneyInput(text: string | number | null | undefined): number | '' {
  if (text === null || text === undefined || text === '') return '';

  if (typeof text === 'number') {
    if (!Number.isFinite(text) || text < 0) return '';
    const formatted = formatMoneyInput(text);
    return formatted ? parseMoneyInput(formatted) : '';
  }

  const parts = extractMoneyParts(text);
  if (!parts) return '';
  const numericText = parts.fracPart ? `${parts.intPart}.${parts.fracPart}` : parts.intPart;
  const parsed = Number(numericText);
  return Number.isFinite(parsed) ? parsed : '';
}

export function computeMoneyCaret(
  raw: string,
  rawCaret: number | null,
  formatted: string,
): number | null {
  if (rawCaret === null) return null;

  const cleaned = raw.replace(/[^0-9.,]/g, '');
  const hasDecimalComma = /^([0-9.,]*\d),(\d{1,2})$/.test(cleaned);
  const decimalCommaIndex = hasDecimalComma ? raw.lastIndexOf(',') : -1;

  let meaningfulCount = 0;
  const limit = Math.min(rawCaret, raw.length);
  for (let i = 0; i < limit; i += 1) {
    const ch = raw[i];
    if ((ch >= '0' && ch <= '9') || i === decimalCommaIndex) {
      meaningfulCount += 1;
    }
  }

  if (meaningfulCount === 0) return 0;

  let seen = 0;
  for (let i = 0; i < formatted.length; i += 1) {
    const ch = formatted[i];
    if ((ch >= '0' && ch <= '9') || ch === ',') {
      seen += 1;
      if (seen === meaningfulCount) return i + 1;
    }
  }

  return formatted.length;
}
