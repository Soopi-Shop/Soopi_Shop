export const MAX_MONEY_INTEGER_DIGITS = 12;

function groupThousands(intDigits: string): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function normalizeIntDigits(rawDigits: string): string {
  if (!rawDigits) return '';
  const stripped = rawDigits.replace(/^0+(?=\d)/, '');
  return stripped.slice(0, MAX_MONEY_INTEGER_DIGITS);
}

function integerNumberToDigits(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '';
  const rounded = Math.round(value);
  if (!Number.isFinite(rounded) || rounded < 0) return '';
  const raw = rounded >= 1e21 ? BigInt(rounded).toString() : String(rounded);
  return normalizeIntDigits(raw);
}

function extractMoneyIntDigits(text: string, allowDotDecimal = true): string {
  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith('-')) return '';

  if (allowDotDecimal && /^\d+\.\d{1,2}$/.test(trimmed)) {
    return integerNumberToDigits(Number(trimmed));
  }

  const cleaned = trimmed.replace(/[^0-9.,]/g, '');
  if (!cleaned) return '';

  const decimalCommaMatch = /^([0-9.,]*\d),(\d{1,2})$/.exec(cleaned);
  const intSource = decimalCommaMatch ? decimalCommaMatch[1] : cleaned;
  return normalizeIntDigits(intSource.replace(/\D/g, ''));
}

// Formats stored/prop/API money values (accepts numbers and dot-decimal strings like "500000.00").
export function formatMoneyInput(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';

  const intPart = typeof value === 'number'
    ? integerNumberToDigits(value)
    : extractMoneyIntDigits(value);
  return intPart ? groupThousands(intPart) : '';
}

// Formats live user input while typing/editing (treats "." strictly as a thousands separator).
export function formatTypedMoneyInput(text: string): string {
  if (!text) return '';

  const intPart = extractMoneyIntDigits(text, false);
  return intPart ? groupThousands(intPart) : '';
}

export function parseMoneyInput(text: string | number | null | undefined): number | '' {
  if (text === null || text === undefined || text === '') return '';

  const intPart = typeof text === 'number'
    ? integerNumberToDigits(text)
    : extractMoneyIntDigits(text);
  if (!intPart) return '';
  const parsed = Number(intPart);
  return Number.isFinite(parsed) ? parsed : '';
}

export function computeMoneyCaret(
  raw: string,
  rawCaret: number | null,
  formatted: string,
): number | null {
  if (rawCaret === null) return null;

  let digitCount = 0;
  const limit = Math.min(rawCaret, raw.length);
  for (let i = 0; i < limit; i += 1) {
    const ch = raw[i];
    if (ch >= '0' && ch <= '9') {
      digitCount += 1;
    }
  }

  if (digitCount === 0) return 0;

  let seen = 0;
  for (let i = 0; i < formatted.length; i += 1) {
    const ch = formatted[i];
    if (ch >= '0' && ch <= '9') {
      seen += 1;
      if (seen === digitCount) return i + 1;
    }
  }

  return formatted.length;
}
