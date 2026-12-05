import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { catalogError } from '../lib/catalog';

export const control = 'w-full rounded border border-gray-300 bg-white px-3 py-2 text-gray-900 disabled:opacity-50';
export const action = 'rounded border border-gray-300 bg-white px-3 py-2 text-gray-900 hover:bg-gray-50 disabled:opacity-50';
export const panel = 'space-y-4 rounded-lg border border-gray-200 bg-white p-4 text-left text-gray-900';
export type Values = Record<string, string | number | boolean | null>;
export interface Field {
  name: string; label: string; type?: 'text' | 'number' | 'url' | 'textarea' | 'checkbox' | 'select';
  options?: { value: string | number; label: string }[]; required?: boolean; nullable?: boolean;
  min?: number; max?: number; step?: string; maxLength?: number; pattern?: string;
}
export function Notice({ error }: { error: unknown }) { return error ? <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{catalogError(error)}</p> : null; }
export function QueryState({ query, children }: { query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }; children: ReactNode }) {
  if (query.isPending) return <p role="status">Đang tải dữ liệu...</p>;
  if (query.isError) return <div><Notice error={query.error} /><button type="button" className={action} onClick={() => { void query.refetch(); }}>Thử lại</button></div>;
  return children;
}
export function RecordForm({ fields, initial, onSave, busy, title }: {
  fields: Field[]; initial: Values; onSave: (values: Values) => void; busy: boolean; title: string;
}) {
  const [values, setValues] = useState<Values>(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result: Values = {};
    fields.forEach(field => {
      const value = values[field.name] ?? '';
      result[field.name] = field.nullable && value === '' ? null : field.type === 'number' ? Number(value) : value;
      if (field.type === 'select' && typeof initial[field.name] === 'number') result[field.name] = Number(value);
      if (field.name === 'parentId') result[field.name] = value === '' ? null : Number(value);
    });
    onSave(result);
  };
  return <form onSubmit={submit} className={panel} aria-label={title}>
    <h2 className="text-xl font-semibold">{title}</h2>
    <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
      {fields.map(field => <label key={field.name} className={`flex min-w-0 flex-col gap-1 ${field.type === 'textarea' ? 'sm:col-span-2' : ''}`}>
        {field.label}
        {field.type === 'checkbox' ? <input type="checkbox" className="size-5" checked={Boolean(values[field.name])} onChange={event => setValues({ ...values, [field.name]: event.target.checked })} /> :
          field.type === 'select' ? <select className={control} value={String(values[field.name] ?? '')} required={field.required}
            onChange={event => setValues({ ...values, [field.name]: event.target.value })}>
            {field.options?.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select> : field.type === 'textarea' ? <textarea className={control} rows={4} maxLength={field.maxLength} value={String(values[field.name] ?? '')}
            onChange={event => setValues({ ...values, [field.name]: event.target.value })} /> :
            <input className={control} type={field.type || 'text'} required={field.required} min={field.min} max={field.max} step={field.step} pattern={field.pattern}
              maxLength={field.maxLength} value={String(values[field.name] ?? '')} onChange={event => setValues({ ...values, [field.name]: event.target.value })} />}
      </label>)}
    </fieldset>
    <button className={action} disabled={busy} type="submit">{busy ? 'Đang lưu...' : 'Lưu thay đổi'}</button>
  </form>;
}
