import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { catalogError } from '../lib/catalog';
import { formatMoneyInput, parseMoneyInput } from '../lib/moneyInput';
import { Combobox } from './Combobox';
import type { ComboboxOption } from './Combobox';
import { MoneyInput } from './MoneyInput';

export const control = 'w-full min-w-0 rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-normal text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-900 disabled:cursor-not-allowed disabled:opacity-50';
export const action = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
export const primaryAction = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-zinc-950 bg-zinc-950 px-3.5 py-1.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50';
export const panel = 'space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-5 text-left text-zinc-950';
export const fieldLabel = 'flex min-w-0 flex-col gap-1.5 text-sm font-medium text-zinc-700';
export type RecordFormValue = string | number | boolean | null;
export type Values = Record<string, RecordFormValue>;
export interface RecordFormExtraHelpers {
  setValue: (name: string, value: RecordFormValue) => void;
}
export interface Field {
  name: string; label: string; type?: 'text' | 'number' | 'money' | 'url' | 'textarea' | 'checkbox' | 'select';
  options?: { value: string | number; label: string }[]; required?: boolean; nullable?: boolean;
  min?: number; max?: number; step?: string; maxLength?: number; pattern?: string;
  placeholder?: string; title?: string;
}
export function Notice({ error }: { error: unknown }) { return error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{catalogError(error)}</p> : null; }
export function QueryState({ query, children }: { query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }; children: ReactNode }) {
  if (query.isPending) return <p role="status" className="text-sm text-zinc-600">Đang tải dữ liệu...</p>;
  if (query.isError) return <div className="space-y-3"><Notice error={query.error} /><button type="button" className={action} onClick={() => { void query.refetch(); }}>Thử lại</button></div>;
  return children;
}
function formatInitialValues(fields: Field[], initial: Values): Values {
  const formatted: Values = { ...initial };
  fields.forEach(field => {
    if (field.type === 'money') {
      const raw = initial[field.name];
      formatted[field.name] = typeof raw === 'number' || typeof raw === 'string' ? formatMoneyInput(raw) : '';
    }
  });
  return formatted;
}
function normalizeValues(fields: Field[], initial: Values, values: Values): Values {
  const result: Values = {};
  fields.forEach(field => {
    const value = values[field.name] ?? '';
    if (field.type === 'money') {
      const parsed = parseMoneyInput(typeof value === 'string' || typeof value === 'number' ? value : '');
      result[field.name] = field.nullable && parsed === '' ? null : parsed;
      return;
    }
    result[field.name] = field.nullable && value === '' ? null : field.type === 'number' ? Number(value) : value;
    if (field.type === 'select' && typeof initial[field.name] === 'number') result[field.name] = Number(value);
    if (field.name === 'parentId') result[field.name] = value === '' ? null : Number(value);
  });
  return result;
}
export function RecordForm({ fields, initial, onSave, onChange, onCancel, busy, actionsDisabled = false, title, heading, headingId, submitLabel, error, extra, className = panel }: {
  fields: Field[]; initial: Values; onSave: (values: Values) => void; onChange?: (values: Values) => void; onCancel?: () => void;
  busy: boolean; actionsDisabled?: boolean; title: string; heading?: string; headingId?: string; submitLabel?: string; error?: unknown;
  extra?: ReactNode | ((helpers: RecordFormExtraHelpers) => ReactNode); className?: string;
}) {
  const [valuesState, setValuesState] = useState<{ values: Values; revision: number }>(() => ({
    values: formatInitialValues(fields, initial),
    revision: 0,
  }));
  const values = valuesState.values;
  const fieldsRef = useRef(fields);
  const initialRef = useRef(initial);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    fieldsRef.current = fields;
    initialRef.current = initial;
    onChangeRef.current = onChange;
  }, [fields, initial, onChange]);

  useEffect(() => {
    if (valuesState.revision === 0) return;
    onChangeRef.current?.(normalizeValues(fieldsRef.current, initialRef.current, valuesState.values));
  }, [valuesState]);

  const updateValue = useCallback((name: string, value: RecordFormValue) => {
    setValuesState(prev => ({
      values: { ...prev.values, [name]: value },
      revision: prev.revision + 1,
    }));
  }, []);

  const actionsLocked = busy || actionsDisabled;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (actionsLocked) return;
    const result = normalizeValues(fields, initial, values);
    const missingRequiredMoney = fields.some(field => field.type === 'money' && field.required && result[field.name] === '');
    const missingRequiredSelect = fields.some(field => {
      if (field.type !== 'select' || !field.required) return false;
      const rawValue = String(values[field.name] ?? '');
      return rawValue === '' || !(field.options ?? []).some(option => String(option.value) === rawValue);
    });
    if (missingRequiredMoney || missingRequiredSelect) return;
    onSave(result);
  };
  const extraContent = typeof extra === 'function' ? extra({ setValue: updateValue }) : extra;
  return <form onSubmit={submit} className={className} aria-label={title}>
    <h2 id={headingId} className="mt-0! mx-0! mb-4! text-lg! font-bold! tracking-tight! text-zinc-950!">{heading ?? title}</h2>
    <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
      {fields.map(field => {
        if (field.type === 'checkbox') {
          return <label key={field.name} className="flex min-w-0 flex-row-reverse items-center justify-end gap-2 text-sm font-medium text-zinc-700 sm:self-end sm:min-h-[34px]">
            <span>{field.label}</span>
            <input type="checkbox" className="size-4 shrink-0 accent-zinc-950" checked={Boolean(values[field.name])} onChange={event => updateValue(field.name, event.target.checked)} />
          </label>;
        }
        if (field.type === 'select') {
          const selectOptions: ComboboxOption[] = (field.options ?? []).map(option => ({
            value: String(option.value),
            label: option.label,
          }));
          const rawValue = String(values[field.name] ?? '');
          const selectValue = selectOptions.some(option => option.value === rawValue)
            ? rawValue
            : '';
          return <Combobox
            key={field.name}
            label={field.label}
            labelClassName="text-sm font-medium text-zinc-700"
            value={selectValue}
            placeholder={field.placeholder ?? `Chọn ${field.label.toLowerCase()}`}
            required={field.required}
            disabled={busy}
            onChange={nextValue => updateValue(field.name, nextValue)}
            options={selectOptions}
          />;
        }
        return <label key={field.name} className={`${fieldLabel}${field.type === 'textarea' ? ' sm:col-span-2' : ''}`}>
          {field.label}
          {field.type === 'textarea' ? <textarea className={control} rows={4} maxLength={field.maxLength} placeholder={field.placeholder} title={field.title} value={String(values[field.name] ?? '')}
            onChange={event => updateValue(field.name, event.target.value)} /> : field.type === 'money' ?
            <MoneyInput className={control} required={field.required}
              value={String(values[field.name] ?? '')}
              onChange={(_rawValue, formatted) => updateValue(field.name, formatted)} /> :
            <input className={control} type={field.type || 'text'} required={field.required} min={field.min} max={field.max} step={field.step} pattern={field.pattern}
              maxLength={field.maxLength} placeholder={field.placeholder} title={field.title} value={String(values[field.name] ?? '')} onChange={event => updateValue(field.name, event.target.value)} />}
        </label>;
      })}
      {extraContent ? <div className="min-w-0 sm:col-span-2">{extraContent}</div> : null}
    </fieldset>
    <Notice error={error} />
    {onCancel ? (
      <div className="mt-1 flex justify-end gap-2">
        <button className={action} disabled={actionsLocked} type="button" onClick={onCancel}>Hủy</button>
        <button className={primaryAction} disabled={actionsLocked} type="submit">{busy ? 'Đang lưu...' : (submitLabel ?? 'Lưu thay đổi')}</button>
      </div>
    ) : (
      <button className={primaryAction} disabled={actionsLocked} type="submit">{busy ? 'Đang lưu...' : (submitLabel ?? 'Lưu thay đổi')}</button>
    )}
  </form>;
}
