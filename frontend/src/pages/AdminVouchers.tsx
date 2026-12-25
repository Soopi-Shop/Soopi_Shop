import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthContext } from '../hooks/useAuthContext';
import { fetchCategories } from '../lib/productSearch';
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

const control = 'rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm text-zinc-900 transition hover:border-zinc-400 disabled:opacity-50';
const primaryBtn = 'rounded-xl border border-zinc-950 bg-zinc-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50';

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

function toDatetimeLocal(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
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

export function AdminVouchers() {
  const { getToken, currentUserId, isAdmin } = useAuthContext();
  const client = useQueryClient();
  const [filters, setFilters] = useState<VoucherFilters>({ query: '', active: '', page: 0 });
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<FormState | null>(null);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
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
      setSuccess(vars.id == null ? 'Đã tạo voucher mới thành công.' : 'Đã cập nhật voucher thành công.');
      await client.invalidateQueries({ queryKey: ['admin-vouchers'] });
    },
  });

  const statusMutation = useMutation({
    onMutate: () => setSuccess(''),
    mutationFn: ({ id, active }: { id: number; active: boolean }) =>
      toggleVoucherStatus(getToken, id, active),
    onSuccess: async updated => {
      setSuccess(updated.active ? `Đã bật voucher ${updated.code}.` : `Đã tắt voucher ${updated.code}.`);
      await client.invalidateQueries({ queryKey: ['admin-vouchers'] });
    },
  });

  useEffect(() => {
    if (editing && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
    }
  }, [editing]);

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
    setSuccess('');
    setEditing(emptyForm());
  };

  const openEdit = (v: VoucherAdminView) => {
    saveMutation.reset();
    setFormError('');
    setSuccess('');
    setEditing(fromVoucher(v));
  };

  const submitForm = (event: React.FormEvent) => {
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
    const start = new Date(editing.startAt);
    const end = new Date(editing.endAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      setFormError('Thời gian kết thúc phải sau thời gian bắt đầu.');
      return;
    }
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

  return (
    <section className="mx-auto max-w-6xl space-y-5 rounded-lg bg-white p-4 text-left text-gray-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold !text-gray-900">Quản lý Voucher</h1>
          <p className="mt-1 text-gray-600">Tạo, chỉnh sửa và quản lý trạng thái mã giảm giá.</p>
        </div>
        <button className={primaryBtn} type="button" onClick={openCreate}>
          + Tạo voucher
        </button>
      </div>

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={event => {
          event.preventDefault();
          setFilters({ ...filters, query: search.trim(), page: 0 });
        }}
      >
        <label className="flex w-full flex-col gap-1 sm:w-auto sm:min-w-60 sm:flex-1">
          Tìm mã hoặc tên voucher
          <input
            className={`${control} w-full`}
            value={search}
            maxLength={150}
            placeholder="Ví dụ: SOOPI10, Giảm 10%"
            onChange={event => setSearch(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          Trạng thái
          <select
            className={control}
            value={filters.active}
            onChange={event =>
              setFilters({ ...filters, active: event.target.value as VoucherFilters['active'], page: 0 })
            }
          >
            <option value="">Tất cả trạng thái</option>
            <option value="true">Đang bật</option>
            <option value="false">Đang tắt</option>
          </select>
        </label>
        <button className={control} type="submit">
          Tìm kiếm
        </button>
        <button
          className={control}
          type="button"
          disabled={vouchers.isFetching}
          onClick={() => {
            void vouchers.refetch();
          }}
        >
          Tải lại
        </button>
      </form>

      {success && (
        <p role="status" className="rounded bg-green-50 p-3 text-green-800">
          {success}
        </p>
      )}
      {statusMutation.isError && (
        <p role="alert" className="rounded bg-red-50 p-3 text-red-800">
          {voucherError(statusMutation.error)}
        </p>
      )}
      {(vouchers.isPending || needsPageCorrection) && (
        <p role="status">Đang tải danh sách voucher...</p>
      )}
      {vouchers.isError && (
        <p role="alert" className="rounded bg-red-50 p-3 text-red-800">
          {voucherError(vouchers.error)}
        </p>
      )}

      {data && !vouchers.isError && !needsPageCorrection && (
        <>
          <p role="status">
            {data.totalElements} voucher{vouchers.isFetching ? ' · Đang cập nhật...' : ''}
          </p>
          {data.items.length === 0 ? (
            <p>Không tìm thấy voucher phù hợp.</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-zinc-200/80 bg-white">
              <table className="w-full min-w-[760px] text-sm">
                <caption className="sr-only">Danh sách mã giảm giá</caption>
                <thead className="bg-zinc-50/80 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  <tr>
                    {['Mã', 'Tên & Phạm vi', 'Mức giảm', 'Đơn tối thiểu', 'Lượt dùng', 'Hiệu lực', 'Trạng thái', 'Thao tác'].map(
                      label => (
                        <th key={label} className="p-3.5 text-left">
                          {label}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {data.items.map(v => (
                    <tr key={v.id} className="border-t border-zinc-100 hover:bg-zinc-50/60">
                      <td className="p-3.5">
                        <span className="inline-block rounded-lg border border-red-200 bg-red-50 px-2.5 py-0.5 font-mono text-xs font-bold text-red-700">
                          {v.code}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className="block font-medium">{v.name}</span>
                        <span className="text-xs text-gray-500">
                          {v.applicableCategoryName ? `Danh mục: ${v.applicableCategoryName}` : 'Toàn bộ sản phẩm'}
                        </span>
                      </td>
                      <td className="p-3">
                        {v.discountType === 'PERCENT' ? (
                          <span>
                            {v.discountValue}%
                            {v.maxDiscountAmount != null ? ` (tối đa ${formatVnd(v.maxDiscountAmount)})` : ''}
                          </span>
                        ) : (
                          <span>{formatVnd(v.discountValue)}</span>
                        )}
                      </td>
                      <td className="p-3">{formatVnd(v.minOrderValue)}</td>
                      <td className="p-3">
                        {v.usedCount} / {v.usageLimit}
                        <span className="block text-xs text-gray-500">Tối đa {v.perUserLimit}/khách</span>
                      </td>
                      <td className="p-3 text-xs">
                        <span className="block">Từ: {new Date(v.startAt).toLocaleString('vi-VN')}</span>
                        <span className="block">Đến: {new Date(v.endAt).toLocaleString('vi-VN')}</span>
                      </td>
                      <td className="whitespace-nowrap p-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            v.active ? 'bg-emerald-50 text-emerald-700' : 'bg-zinc-100 text-zinc-600'
                          }`}
                        >
                          {v.active ? 'Đang bật' : 'Đã tắt'}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-2">
                          <button
                            className={control}
                            type="button"
                            disabled={statusMutation.isPending}
                            onClick={() => openEdit(v)}
                          >
                            Sửa
                          </button>
                          <button
                            className={control}
                            type="button"
                            disabled={statusMutation.isPending}
                            onClick={() => statusMutation.mutate({ id: v.id, active: !v.active })}
                          >
                            {v.active ? 'Tắt' : 'Bật'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <nav className="flex flex-wrap items-center gap-3" aria-label="Phân trang voucher">
            <button
              className={control}
              disabled={filters.page === 0 || vouchers.isFetching}
              onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
            >
              Trang trước
            </button>
            <span>
              Trang {data.page + 1} / {Math.max(1, data.totalPages)}
            </span>
            <button
              className={control}
              disabled={filters.page + 1 >= data.totalPages || vouchers.isFetching}
              onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
            >
              Trang sau
            </button>
          </nav>
        </>
      )}

      {editing && (
        <dialog
          ref={dialog}
          aria-labelledby="voucher-dialog-title"
          className="m-auto w-[calc(100%_-_2rem)] max-w-xl rounded-lg border border-gray-200 bg-white p-6 text-gray-900 shadow-xl backdrop:bg-black/40"
          onCancel={event => {
            if (saveMutation.isPending) event.preventDefault();
            else setEditing(null);
          }}
        >
          <h2 id="voucher-dialog-title" className="mb-4 text-xl font-bold !text-gray-900">
            {editing.id == null ? 'Tạo voucher mới' : `Chỉnh sửa voucher ${editing.code}`}
          </h2>
          <form className="grid grid-cols-1 gap-3 md:grid-cols-2" onSubmit={submitForm}>
            <label className="flex flex-col gap-1 text-sm">
              Mã voucher
              <input
                className={control}
                required
                minLength={3}
                maxLength={50}
                value={editing.code}
                onChange={event => setEditing({ ...editing, code: event.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Tên chương trình
              <input
                className={control}
                required
                maxLength={255}
                value={editing.name}
                onChange={event => setEditing({ ...editing, name: event.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Loại giảm giá
              <select
                className={control}
                value={editing.discountType}
                onChange={event =>
                  setEditing({ ...editing, discountType: event.target.value as DiscountType })
                }
              >
                <option value="PERCENT">Phần trăm (%)</option>
                <option value="FIXED">Số tiền cố định (VND)</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Giá trị giảm
              <input
                className={control}
                type="number"
                step="0.01"
                min="0.01"
                required
                value={editing.discountValue}
                onChange={event => setEditing({ ...editing, discountValue: event.target.value })}
              />
            </label>
            {editing.discountType === 'PERCENT' && (
              <label className="flex flex-col gap-1 text-sm">
                Giảm tối đa (VND)
                <input
                  className={control}
                  type="number"
                  step="1"
                  min="0"
                  placeholder="Bỏ trống nếu không giới hạn"
                  value={editing.maxDiscountAmount}
                  onChange={event => setEditing({ ...editing, maxDiscountAmount: event.target.value })}
                />
              </label>
            )}
            <label className="flex flex-col gap-1 text-sm">
              Giá trị đơn tối thiểu (VND)
              <input
                className={control}
                type="number"
                step="1"
                min="0"
                required
                value={editing.minOrderValue}
                onChange={event => setEditing({ ...editing, minOrderValue: event.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Tổng lượt dùng tối đa
              <input
                className={control}
                type="number"
                min="1"
                required
                value={editing.usageLimit}
                onChange={event => setEditing({ ...editing, usageLimit: event.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Lượt dùng / khách hàng
              <input
                className={control}
                type="number"
                min="1"
                required
                value={editing.perUserLimit}
                onChange={event => setEditing({ ...editing, perUserLimit: event.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Danh mục áp dụng
              <select
                className={control}
                value={editing.applicableCategoryId}
                onChange={event => setEditing({ ...editing, applicableCategoryId: event.target.value })}
              >
                <option value="">Tất cả danh mục</option>
                {editing.applicableCategoryId && !categories.data?.some(c => String(c.id) === editing.applicableCategoryId) && (
                  <option value={editing.applicableCategoryId} disabled>Danh mục hiện tại chưa khả dụng</option>
                )}
                {categories.data?.map(category => (
                  <option key={category.id} value={category.id}>{category.name}</option>
                ))}
              </select>
              {categories.isFetching && <span>Đang tải danh mục...</span>}
              {categories.isError && <span role="alert">Không tải được danh mục. <button type="button" onClick={() => void categories.refetch()}>Thử lại</button></span>}
            </label>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input
                type="checkbox"
                checked={editing.active}
                onChange={event => setEditing({ ...editing, active: event.target.checked })}
              />
              Kích hoạt ngay
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Bắt đầu hiệu lực
              <input
                className={control}
                type="datetime-local"
                required
                value={editing.startAt}
                onChange={event => setEditing({ ...editing, startAt: event.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Kết thúc hiệu lực
              <input
                className={control}
                type="datetime-local"
                required
                value={editing.endAt}
                onChange={event => setEditing({ ...editing, endAt: event.target.value })}
              />
            </label>

            {(formError || saveMutation.isError) && (
              <p role="alert" className="col-span-full rounded bg-red-50 p-2 text-sm text-red-700">
                {formError || voucherError(saveMutation.error)}
              </p>
            )}

            <div className="col-span-full mt-2 flex justify-end gap-3">
              <button
                className={control}
                type="button"
                disabled={saveMutation.isPending}
                onClick={() => setEditing(null)}
              >
                Hủy
              </button>
              <button className={primaryBtn} type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? 'Đang lưu...' : 'Lưu voucher'}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </section>
  );
}
