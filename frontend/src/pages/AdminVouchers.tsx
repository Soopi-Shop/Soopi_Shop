import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Combobox } from '../components/Combobox';
import type { ComboboxOption } from '../components/Combobox';
import { DatePicker } from '../components/DatePicker';
import { MoneyInput } from '../components/MoneyInput';
import { useAuthContext } from '../hooks/useAuthContext';
import { fetchCategories } from '../lib/productSearch';
import { showToast } from '../lib/toast';
import {
  createVoucher,
  formatVnd,
  listVouchers,
  toggleVoucherStatus,
  updateVoucher,
  voucherError,
} from '../lib/vouchers';
import type {
  DiscountType,
  VoucherAdminView,
  VoucherFilters,
  VoucherInput,
} from '../lib/vouchers';

const whiteBtn = 'inline-flex h-[34px] items-center justify-center whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
const blackBtn = 'inline-flex h-[34px] items-center justify-center whitespace-nowrap rounded-xl border border-zinc-950 bg-zinc-950 px-3.5 py-1.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50';
const inputClass = 'h-[34px] w-full min-w-0 rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-normal leading-5 text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-900 disabled:cursor-not-allowed disabled:opacity-50';
const dateTriggerClass = 'inline-flex h-[34px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm leading-5 text-zinc-900 transition hover:border-zinc-400 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-900';
const actionBtn = 'rounded-xl border border-zinc-200 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-800 whitespace-nowrap transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
const filterLabel = 'flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-zinc-600';
const fieldLabel = 'flex min-w-0 flex-col gap-1.5 text-sm font-medium text-zinc-700';

interface FormState {
  id: number | null;
  usedCount: number;
  code: string;
  name: string;
  discountType: DiscountType;
  discountValue: string;
  maxDiscountAmount: string;
  minOrderValue: string;
  usageLimit: string;
  perUserLimit: string;
  applicableCategoryId: string;
  startAt: string;
  endAt: string;
  active: boolean;
}

type VoucherStatusKey = 'DISABLED' | 'EXPIRED' | 'EXHAUSTED' | 'SCHEDULED' | 'ACTIVE';

interface VoucherStatusMeta {
  key: VoucherStatusKey;
  label: string;
  badgeClass: string;
}

const VOUCHER_STATUS_META: Record<VoucherStatusKey, VoucherStatusMeta> = {
  DISABLED: { key: 'DISABLED', label: 'Đã tắt', badgeClass: 'bg-zinc-100 text-zinc-700' },
  EXPIRED: { key: 'EXPIRED', label: 'Hết hạn', badgeClass: 'bg-red-100 text-red-900' },
  EXHAUSTED: { key: 'EXHAUSTED', label: 'Hết lượt', badgeClass: 'bg-red-100 text-red-900' },
  SCHEDULED: { key: 'SCHEDULED', label: 'Chưa bắt đầu', badgeClass: 'bg-amber-100 text-amber-900' },
  ACTIVE: { key: 'ACTIVE', label: 'Đang áp dụng', badgeClass: 'bg-green-100 text-green-900' },
};

const STATUS_FILTER_OPTIONS: ComboboxOption[] = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'true', label: 'Đang bật' },
  { value: 'false', label: 'Đã tắt' },
];

const DISCOUNT_TYPE_FILTER_OPTIONS: ComboboxOption[] = [
  { value: '', label: 'Tất cả loại giảm' },
  { value: 'PERCENT', label: 'Phần trăm (%)' },
  { value: 'FIXED', label: 'Số tiền cố định (VNĐ)' },
];

const DISCOUNT_TYPE_OPTIONS: ComboboxOption[] = [
  { value: 'PERCENT', label: 'Phần trăm (%)' },
  { value: 'FIXED', label: 'Số tiền cố định (VNĐ)' },
];

function getVoucherStatus(v: VoucherAdminView, now: number): VoucherStatusMeta {
  if (!v.active) return VOUCHER_STATUS_META.DISABLED;
  const endMs = Date.parse(v.endAt);
  if (Number.isFinite(endMs) && endMs <= now) return VOUCHER_STATUS_META.EXPIRED;
  if (v.usedCount >= v.usageLimit) return VOUCHER_STATUS_META.EXHAUSTED;
  const startMs = Date.parse(v.startAt);
  if (Number.isFinite(startMs) && startMs > now) return VOUCHER_STATUS_META.SCHEDULED;
  return VOUCHER_STATUS_META.ACTIVE;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toLocalDateIso(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function toDatetimeLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${toLocalDateIso(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatVoucherDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function splitDateTime(value: string): { date: string; time: string } {
  const sepIndex = value.indexOf('T');
  if (sepIndex === -1) {
    return { date: value, time: '' };
  }
  return {
    date: value.slice(0, sepIndex),
    time: value.slice(sepIndex + 1),
  };
}

function combineDateTime(date: string, time: string): string {
  if (!date && !time) return '';
  return `${date}T${time}`;
}

function formatTimeInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9:]/g, '');
  if (!cleaned.includes(':') && cleaned.length === 4) {
    return `${cleaned.slice(0, 2)}:${cleaned.slice(2)}`;
  }
  return cleaned.slice(0, 5);
}

type ParsedDateTimeResult =
  | { ok: true; date: Date }
  | { ok: false; reason: 'date' | 'time' };

function parseLocalDateTime(value: string): ParsedDateTimeResult {
  const { date: datePart, time: timePart } = splitDateTime(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return { ok: false, reason: 'date' };
  }
  const [year, month, day] = datePart.split('-').map(Number);
  const checkDate = new Date(year, month - 1, day);
  if (
    checkDate.getFullYear() !== year
    || checkDate.getMonth() !== month - 1
    || checkDate.getDate() !== day
  ) {
    return { ok: false, reason: 'date' };
  }
  if (!/^\d{2}:\d{2}$/.test(timePart)) {
    return { ok: false, reason: 'time' };
  }
  const [hour, minute] = timePart.split(':').map(Number);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return { ok: false, reason: 'time' };
  }
  const dt = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    Number.isNaN(dt.getTime())
    || dt.getFullYear() !== year
    || dt.getMonth() !== month - 1
    || dt.getDate() !== day
    || dt.getHours() !== hour
    || dt.getMinutes() !== minute
  ) {
    return { ok: false, reason: 'time' };
  }
  return { ok: true, date: dt };
}

function emptyForm(): FormState {
  const now = new Date();
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  return {
    id: null,
    usedCount: 0,
    code: '',
    name: '',
    discountType: 'PERCENT',
    discountValue: '10',
    maxDiscountAmount: '',
    minOrderValue: '0',
    usageLimit: '100',
    perUserLimit: '1',
    applicableCategoryId: '',
    startAt: toDatetimeLocal(now.toISOString()),
    endAt: toDatetimeLocal(nextWeek.toISOString()),
    active: true,
  };
}

function fromVoucher(v: VoucherAdminView): FormState {
  return {
    id: v.id,
    usedCount: v.usedCount,
    code: v.code,
    name: v.name,
    discountType: v.discountType,
    discountValue: String(v.discountValue),
    maxDiscountAmount: v.maxDiscountAmount == null ? '' : String(v.maxDiscountAmount),
    minOrderValue: String(v.minOrderValue),
    usageLimit: String(v.usageLimit),
    perUserLimit: String(v.perUserLimit),
    applicableCategoryId: v.applicableCategoryId == null ? '' : String(v.applicableCategoryId),
    startAt: toDatetimeLocal(v.startAt),
    endAt: toDatetimeLocal(v.endAt),
    active: v.active,
  };
}

export interface AdminVouchersProps {
  now?: number;
}

export function AdminVouchers({ now }: AdminVouchersProps = {}) {
  const { getToken, currentUserId, isAdmin } = useAuthContext();
  const client = useQueryClient();
  const [initialNow] = useState(() => Date.now());
  const [filters, setFilters] = useState<VoucherFilters>({ query: '', active: '', discountType: '', page: 0 });
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<FormState | null>(null);
  const [formError, setFormError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const ignoreNextCancelRef = useRef(false);

  const categories = useQuery({
    queryKey: ['voucher-categories'],
    queryFn: ({ signal }) => fetchCategories(signal),
    enabled: isAdmin && editing !== null,
    retry: false,
  });

  const vouchers = useQuery({
    queryKey: ['admin-vouchers', currentUserId, filters],
    queryFn: ({ signal }) => listVouchers(getToken, filters, signal),
    enabled: isAdmin && currentUserId !== undefined,
    retry: false,
  });

  const saveMutation = useMutation({
    mutationFn: ({ id, input }: { id: number | null; input: VoucherInput }) =>
      id == null ? createVoucher(getToken, input) : updateVoucher(getToken, id, input),
    onSuccess: async (_saved, vars) => {
      setEditing(null);
      setFormError('');
      showToast({
        kind: 'success',
        text: vars.id == null ? 'Đã tạo voucher mới thành công.' : 'Đã cập nhật voucher thành công.',
      });
      await client.invalidateQueries({ queryKey: ['admin-vouchers'] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) =>
      toggleVoucherStatus(getToken, id, active),
    onSuccess: async updated => {
      showToast({
        kind: 'success',
        text: updated.active ? `Đã bật voucher ${updated.code}.` : `Đã tắt voucher ${updated.code}.`,
      });
      await client.invalidateQueries({ queryKey: ['admin-vouchers'] });
    },
    onError: err => {
      showToast({ kind: 'error', text: voucherError(err) });
    },
  });

  useEffect(() => {
    if (editing && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
    }
  }, [editing]);

  const currentNow = now ?? (vouchers.dataUpdatedAt || initialNow);
  const localToday = toLocalDateIso(new Date(currentNow));
  const data = vouchers.data;
  const lastPage = Math.max(0, (data?.totalPages ?? 1) - 1);
  const needsPageCorrection = Boolean(data && filters.page > lastPage);
  // This guarded update converges in one render; an effect adds an unnecessary
  // render and violates this project's react/set-state-in-effect lint rule.
  if (needsPageCorrection && !vouchers.isError) {
    setFilters({ ...filters, page: lastPage });
  }

  const openCreate = () => {
    saveMutation.reset();
    setFormError('');
    setEditing(emptyForm());
  };

  const openEdit = (v: VoucherAdminView) => {
    saveMutation.reset();
    setFormError('');
    setEditing(fromVoucher(v));
  };

  const submitForm = (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    if (!/^[A-Za-z0-9_-]{3,50}$/.test(editing.code.trim())) {
      setFormError('Mã gồm 3–50 ký tự chữ, số, dấu gạch ngang hoặc gạch dưới.');
      return;
    }
    if (!editing.name.trim()) {
      setFormError('Tên chương trình không được để trống.');
      return;
    }
    const usageLimit = Number(editing.usageLimit);
    const perUserLimit = Number(editing.perUserLimit);
    if (!Number.isSafeInteger(usageLimit) || usageLimit < Math.max(1, editing.usedCount)
        || !Number.isSafeInteger(perUserLimit) || perUserLimit < 1 || perUserLimit > usageLimit) {
      setFormError(`Lượt dùng phải là số nguyên dương; tổng lượt ít nhất ${Math.max(1, editing.usedCount)} và không nhỏ hơn lượt mỗi khách.`);
      return;
    }
    const minOrderValue = Number(editing.minOrderValue);
    const maxDiscountAmount = editing.discountType === 'PERCENT' && editing.maxDiscountAmount.trim() !== ''
      ? Number(editing.maxDiscountAmount) : null;
    if (!editing.minOrderValue.trim() || !Number.isFinite(minOrderValue) || minOrderValue < 0
        || (maxDiscountAmount !== null && (!Number.isFinite(maxDiscountAmount) || maxDiscountAmount < 0))) {
      setFormError('Giá trị đơn tối thiểu và mức giảm tối đa phải là số không âm.');
      return;
    }
    const applicableCategoryId = editing.applicableCategoryId.trim() === '' ? null : Number(editing.applicableCategoryId);
    if (applicableCategoryId !== null && (!Number.isSafeInteger(applicableCategoryId) || applicableCategoryId <= 0
        || !categories.data?.some(category => category.id === applicableCategoryId))) {
      setFormError('Vui lòng chọn danh mục đang hoạt động trong danh sách.');
      return;
    }
    const startParsed = parseLocalDateTime(editing.startAt);
    const endParsed = parseLocalDateTime(editing.endAt);
    if (!startParsed.ok && startParsed.reason === 'date') {
      setFormError('Chọn ngày bắt đầu.');
      return;
    }
    if (!endParsed.ok && endParsed.reason === 'date') {
      setFormError('Chọn ngày kết thúc.');
      return;
    }
    if (!startParsed.ok || !endParsed.ok) {
      setFormError('Nhập giờ theo dạng 24 giờ, ví dụ 08:30.');
      return;
    }
    if (endParsed.date <= startParsed.date) {
      setFormError('Thời gian kết thúc phải sau thời gian bắt đầu.');
      return;
    }
    const start = startParsed.date;
    const end = endParsed.date;
    const discountValue = Number(editing.discountValue);
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      setFormError('Giá trị giảm phải lớn hơn 0.');
      return;
    }
    if (editing.discountType === 'PERCENT' && discountValue > 100) {
      setFormError('Giá trị giảm theo phần trăm không được vượt quá 100%.');
      return;
    }
    setFormError('');
    const input: VoucherInput = {
      code: editing.code.trim().toUpperCase(),
      name: editing.name.trim(),
      discountType: editing.discountType,
      discountValue,
      maxDiscountAmount,
      minOrderValue,
      usageLimit,
      perUserLimit,
      applicableCategoryId,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      active: editing.active,
    };
    saveMutation.mutate({ id: editing.id, input });
  };

  const startParts = editing ? splitDateTime(editing.startAt) : null;
  const endParts = editing ? splitDateTime(editing.endAt) : null;
  const categoryOptions: ComboboxOption[] = [
    { value: '', label: 'Tất cả danh mục' },
    ...(editing && editing.applicableCategoryId && !categories.data?.some(c => String(c.id) === editing.applicableCategoryId)
      ? [{ value: editing.applicableCategoryId, label: 'Danh mục hiện tại chưa khả dụng', disabled: true }]
      : []),
    ...(categories.data?.map(category => ({
      value: String(category.id),
      label: category.name,
    })) ?? []),
  ];

  return (
    <section className="mx-auto w-full min-w-0 max-w-7xl space-y-5 text-left text-zinc-950">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <h1 className="m-0! text-2xl! font-extrabold! tracking-tight! text-zinc-950!">
          Quản lý voucher
        </h1>
        <button className={blackBtn} type="button" onClick={openCreate}>
          Tạo voucher
        </button>
      </div>

      <form
        className="rounded-2xl border border-zinc-200/80 bg-white p-3.5"
        onSubmit={event => {
          event.preventDefault();
          setFilters({ ...filters, query: search.trim(), page: 0 });
        }}
      >
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.25fr)_minmax(10.5rem,0.8fr)_minmax(13.5rem,1fr)_auto]">
          <label className={`${filterLabel} sm:col-span-2 lg:col-span-1`}>
            Tìm mã hoặc tên voucher
            <input
              className={inputClass}
              value={search}
              maxLength={150}
              placeholder="Ví dụ: SOOPI10, Giảm 10%"
              onChange={event => setSearch(event.target.value)}
            />
          </label>
          <Combobox
            label="Trạng thái"
            labelClassName="text-xs font-semibold text-zinc-600"
            value={filters.active}
            onChange={nextValue =>
              setFilters({ ...filters, active: nextValue as VoucherFilters['active'], page: 0 })
            }
            options={STATUS_FILTER_OPTIONS}
          />
          <Combobox
            label="Loại giảm giá"
            labelClassName="text-xs font-semibold text-zinc-600"
            value={filters.discountType ?? ''}
            onChange={nextValue =>
              setFilters({ ...filters, discountType: nextValue as VoucherFilters['discountType'], page: 0 })
            }
            options={DISCOUNT_TYPE_FILTER_OPTIONS}
          />
          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-1">
            <button className={whiteBtn} type="submit">
              Tìm kiếm
            </button>
            <button
              className={whiteBtn}
              type="button"
              disabled={vouchers.isFetching}
              onClick={() => {
                void vouchers.refetch();
              }}
            >
              Tải lại
            </button>
          </div>
        </div>
      </form>

      {(vouchers.isPending || needsPageCorrection) && (
        <p role="status" className="text-sm text-zinc-600">
          Đang tải danh sách voucher...
        </p>
      )}
      {vouchers.isError && (
        <div
          role="alert"
          className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <p className="mt-0! mx-0! mb-3!">{voucherError(vouchers.error)}</p>
          <button
            type="button"
            className={whiteBtn}
            onClick={() => {
              void vouchers.refetch();
            }}
          >
            Thử lại
          </button>
        </div>
      )}

      {data && !vouchers.isError && !needsPageCorrection && (
        <div className="min-w-0 space-y-4">
          <p role="status" className="mt-0! mx-0! mb-3! text-xs font-medium tabular-nums text-zinc-500">
            {data.totalElements} voucher{vouchers.isFetching ? ' · Đang cập nhật...' : ''}
          </p>
          {data.items.length === 0 ? (
            <p className="rounded-2xl border border-zinc-200/80 bg-white p-6 text-center text-sm text-zinc-500">
              Không tìm thấy voucher phù hợp.
            </p>
          ) : (
            <div className="min-w-0 overflow-x-auto rounded-2xl border border-zinc-200/80 bg-white">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">Danh sách mã giảm giá</caption>
                <thead className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold text-zinc-600">
                  <tr>
                    <th className="whitespace-nowrap py-3 pl-4 pr-2 text-xs">Mã</th>
                    <th className="whitespace-nowrap px-2 py-3 text-xs">Chương trình</th>
                    <th className="whitespace-nowrap px-2 py-3 text-right text-xs">Mức giảm</th>
                    <th className="whitespace-nowrap px-2 py-3 text-right text-xs">Đơn tối thiểu</th>
                    <th className="whitespace-nowrap px-2 py-3 text-right text-xs">Lượt dùng</th>
                    <th className="whitespace-nowrap px-2 py-3 text-xs">Hiệu lực</th>
                    <th className="whitespace-nowrap px-2 py-3 text-xs">Trạng thái</th>
                    <th className="whitespace-nowrap py-3 pl-2 pr-4 text-right text-xs">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.items.map(v => {
                    const status = getVoucherStatus(v, currentNow);
                    return (
                      <tr key={v.id} className="hover:bg-zinc-50/60">
                        <td className="whitespace-nowrap py-3 pl-4 pr-2 text-sm font-semibold text-zinc-900">
                          {v.code}
                        </td>
                        <td className="min-w-[9rem] px-2 py-3">
                          <div className="text-sm font-medium text-zinc-900">{v.name}</div>
                          <div className="text-xs text-zinc-500">
                            {v.applicableCategoryName ? `Danh mục: ${v.applicableCategoryName}` : 'Toàn bộ sản phẩm'}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-right">
                          {v.discountType === 'PERCENT' ? (
                            <>
                              <div className="text-sm tabular-nums text-zinc-800">{v.discountValue}%</div>
                              {v.maxDiscountAmount != null && (
                                <div className="text-xs tabular-nums text-zinc-500">
                                  Tối đa {formatVnd(v.maxDiscountAmount)}
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="text-sm tabular-nums text-zinc-800">
                              {formatVnd(v.discountValue)}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-right text-sm tabular-nums text-zinc-800">
                          {formatVnd(v.minOrderValue)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-right">
                          <div className="text-sm tabular-nums text-zinc-800">
                            {v.usedCount} / {v.usageLimit}
                          </div>
                          <div className="text-xs tabular-nums text-zinc-500">
                            {v.perUserLimit} / khách
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-xs tabular-nums">
                          <div className="text-zinc-800">{formatVoucherDateTime(v.startAt)}</div>
                          <div className="text-zinc-500">đến {formatVoucherDateTime(v.endAt)}</div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-3">
                          <span
                            className={`inline-flex shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${status.badgeClass}`}
                          >
                            {status.label}
                          </span>
                        </td>
                        <td className="whitespace-nowrap py-3 pl-2 pr-4 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={v.active}
                              aria-label={`Bật voucher ${v.code}`}
                              disabled={statusMutation.isPending}
                              onClick={() => statusMutation.mutate({ id: v.id, active: !v.active })}
                              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 ${
                                v.active ? 'bg-zinc-950' : 'bg-zinc-300'
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                                  v.active ? 'translate-x-6' : 'translate-x-1'
                                }`}
                              />
                            </button>
                            <button
                              className={actionBtn}
                              type="button"
                              disabled={statusMutation.isPending}
                              onClick={() => openEdit(v)}
                            >
                              Sửa
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <nav className="flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-600" aria-label="Phân trang voucher">
            <button
              type="button"
              className={whiteBtn}
              disabled={filters.page === 0 || vouchers.isFetching}
              onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
            >
              Trang trước
            </button>
            <span className="tabular-nums">
              Trang {data.page + 1} / {Math.max(1, data.totalPages)}
            </span>
            <button
              type="button"
              className={whiteBtn}
              disabled={filters.page + 1 >= data.totalPages || vouchers.isFetching}
              onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
            >
              Trang sau
            </button>
          </nav>
        </div>
      )}

      {editing && startParts && endParts && (
        <dialog
          ref={dialog}
          aria-labelledby="voucher-dialog-title"
          className="m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-[640px] overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 text-left text-zinc-950 backdrop:bg-black/40"
          onKeyDownCapture={event => {
            if (event.key === 'Escape' && dialog.current?.querySelector('[role="dialog"], [role="listbox"]')) {
              ignoreNextCancelRef.current = true;
              const timer = setTimeout(() => {
                ignoreNextCancelRef.current = false;
              }, 0);
              const handle = timer as unknown as { unref?: () => void };
              if (typeof handle?.unref === 'function') {
                handle.unref();
              }
            }
          }}
          onCancel={event => {
            if (
              saveMutation.isPending
              || ignoreNextCancelRef.current
              || event.defaultPrevented
              || Boolean(dialog.current?.querySelector('[role="dialog"], [role="listbox"]'))
            ) {
              event.preventDefault();
              return;
            }
            setEditing(null);
          }}
        >
          <h2
            id="voucher-dialog-title"
            className="mt-0! mx-0! mb-4! text-lg! font-bold! tracking-tight! text-zinc-950!"
          >
            {editing.id == null ? 'Tạo voucher mới' : `Chỉnh sửa voucher ${editing.code}`}
          </h2>
          <form className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={submitForm}>
            <label className={fieldLabel}>
              Mã voucher
              <input
                className={inputClass}
                required
                minLength={3}
                maxLength={50}
                value={editing.code}
                onChange={event => setEditing({ ...editing, code: event.target.value })}
              />
            </label>
            <label className={fieldLabel}>
              Tên chương trình
              <input
                className={inputClass}
                required
                maxLength={255}
                value={editing.name}
                onChange={event => setEditing({ ...editing, name: event.target.value })}
              />
            </label>
            <Combobox
              label="Loại giảm giá"
              value={editing.discountType}
              onChange={nextValue =>
                setEditing({ ...editing, discountType: nextValue as DiscountType })
              }
              options={DISCOUNT_TYPE_OPTIONS}
            />
            <label className={fieldLabel}>
              {editing.discountType === 'PERCENT' ? 'Giá trị giảm (%)' : 'Giá trị giảm (VNĐ)'}
              {editing.discountType === 'FIXED' ? (
                <MoneyInput
                  className={inputClass}
                  required
                  value={editing.discountValue}
                  onChange={value => setEditing({ ...editing, discountValue: value })}
                />
              ) : (
                <input
                  className={`${inputClass} tabular-nums`}
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={editing.discountValue}
                  onChange={event => setEditing({ ...editing, discountValue: event.target.value })}
                />
              )}
            </label>
            {editing.discountType === 'PERCENT' && (
              <label className={fieldLabel}>
                Giảm tối đa (VNĐ)
                <MoneyInput
                  className={inputClass}
                  placeholder="Bỏ trống nếu không giới hạn"
                  value={editing.maxDiscountAmount}
                  onChange={value => setEditing({ ...editing, maxDiscountAmount: value })}
                />
              </label>
            )}
            <label className={fieldLabel}>
              Giá trị đơn tối thiểu (VNĐ)
              <MoneyInput
                className={inputClass}
                required
                value={editing.minOrderValue}
                onChange={value => setEditing({ ...editing, minOrderValue: value })}
              />
            </label>
            <label className={fieldLabel}>
              Tổng lượt dùng tối đa
              <input
                className={`${inputClass} tabular-nums`}
                type="number"
                min="1"
                required
                value={editing.usageLimit}
                onChange={event => setEditing({ ...editing, usageLimit: event.target.value })}
              />
            </label>
            <label className={fieldLabel}>
              Lượt dùng / khách hàng
              <input
                className={`${inputClass} tabular-nums`}
                type="number"
                min="1"
                required
                value={editing.perUserLimit}
                onChange={event => setEditing({ ...editing, perUserLimit: event.target.value })}
              />
            </label>
            <div
              className={`flex min-w-0 flex-col gap-1.5${editing.discountType === 'PERCENT' ? ' sm:col-span-2' : ''}`}
            >
              <Combobox
                label="Danh mục áp dụng"
                searchable
                value={editing.applicableCategoryId}
                onChange={nextValue => setEditing({ ...editing, applicableCategoryId: nextValue })}
                options={categoryOptions}
              />
              {categories.isFetching && (
                <span className="text-xs text-zinc-500">Đang tải danh mục...</span>
              )}
              {categories.isError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  <span>Không tải được danh mục.</span>
                  <button
                    type="button"
                    className={actionBtn}
                    onClick={() => {
                      void categories.refetch();
                    }}
                  >
                    Thử lại
                  </button>
                </div>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-sm font-medium text-zinc-700">Bắt đầu</span>
              <div className="flex min-w-0 items-center gap-2">
                <DatePicker
                  label="Ngày bắt đầu"
                  hideLabel
                  popupStrategy="fixed"
                  className="min-w-0 flex-1"
                  triggerClassName={dateTriggerClass}
                  value={startParts.date}
                  today={localToday}
                  onChange={nextDate =>
                    setEditing({ ...editing, startAt: combineDateTime(nextDate, startParts.time) })
                  }
                />
                <input
                  className={`${inputClass} w-20! flex-none px-2! text-center tabular-nums`}
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  placeholder="HH:mm"
                  aria-label="Giờ bắt đầu"
                  value={startParts.time}
                  onChange={event =>
                    setEditing({
                      ...editing,
                      startAt: combineDateTime(startParts.date, formatTimeInput(event.target.value)),
                    })
                  }
                />
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-sm font-medium text-zinc-700">Kết thúc</span>
              <div className="flex min-w-0 items-center gap-2">
                <DatePicker
                  label="Ngày kết thúc"
                  hideLabel
                  popupStrategy="fixed"
                  className="min-w-0 flex-1"
                  triggerClassName={dateTriggerClass}
                  value={endParts.date}
                  today={localToday}
                  onChange={nextDate =>
                    setEditing({ ...editing, endAt: combineDateTime(nextDate, endParts.time) })
                  }
                />
                <input
                  className={`${inputClass} w-20! flex-none px-2! text-center tabular-nums`}
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  placeholder="HH:mm"
                  aria-label="Giờ kết thúc"
                  value={endParts.time}
                  onChange={event =>
                    setEditing({
                      ...editing,
                      endAt: combineDateTime(endParts.date, formatTimeInput(event.target.value)),
                    })
                  }
                />
              </div>
            </div>
            <label className="flex min-w-0 items-center gap-2 text-sm font-medium text-zinc-700 sm:col-span-2">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-zinc-950"
                checked={editing.active}
                onChange={event => setEditing({ ...editing, active: event.target.checked })}
              />
              <span>{editing.id == null ? 'Kích hoạt ngay' : 'Đang bật'}</span>
            </label>

            {(formError || saveMutation.isError) && (
              <p
                role="alert"
                className="col-span-full m-0! rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
              >
                {formError || voucherError(saveMutation.error)}
              </p>
            )}

            <div className="col-span-full mt-1 flex justify-end gap-2">
              <button
                className={whiteBtn}
                type="button"
                disabled={saveMutation.isPending}
                onClick={() => setEditing(null)}
              >
                Hủy
              </button>
              <button className={blackBtn} type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? 'Đang lưu...' : 'Lưu voucher'}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </section>
  );
}
