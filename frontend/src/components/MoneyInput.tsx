import { useLayoutEffect, useRef, useState } from 'react';
import type { ChangeEvent, InputHTMLAttributes } from 'react';
import { computeMoneyCaret, formatMoneyInput, formatTypedMoneyInput, parseMoneyInput } from '../lib/moneyInput';

export interface MoneyInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'inputMode' | 'value' | 'onChange'> {
  value: string;
  onChange: (rawValue: string, formatted: string) => void;
}

export function MoneyInput({ value, onChange, className, ...rest }: MoneyInputProps) {
  const displayValue = formatMoneyInput(value);
  const pendingCaretRef = useRef<{ input: HTMLInputElement; pos: number } | null>(null);
  const [, setCaretTick] = useState(0);

  useLayoutEffect(() => {
    const pending = pendingCaretRef.current;
    if (!pending) return;
    pendingCaretRef.current = null;
    if (document.activeElement === pending.input && typeof pending.input.setSelectionRange === 'function') {
      pending.input.setSelectionRange(pending.pos, pending.pos);
    }
  });

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    const formatted = formatTypedMoneyInput(raw);
    const nextCaret = computeMoneyCaret(raw, event.target.selectionStart, formatted);
    if (nextCaret !== null && document.activeElement === event.target) {
      pendingCaretRef.current = { input: event.target, pos: nextCaret };
      if (formatted === displayValue) {
        setCaretTick(tick => tick + 1);
      }
    }
    const parsed = parseMoneyInput(formatted);
    const rawValue = parsed === '' ? '' : String(parsed);
    onChange(rawValue, formatted);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      className={className ? `${className} tabular-nums` : 'tabular-nums'}
      value={displayValue}
      onChange={handleChange}
    />
  );
}
