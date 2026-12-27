import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Combobox } from '../components/Combobox';
import type { ComboboxOption } from '../components/Combobox';
import { InfoHint } from '../components/InfoHint';
import { SortableHeader } from '../components/SortableHeader';
import { useAuthContext } from '../hooks/useAuthContext';
import {
  TRANSACTION_TYPE_META,
  fetchInventorySkus,
  fetchInventoryTransactions,
  inventoryError,
  submitStockAdjustment,
  submitStockIn,
} from '../lib/inventory';
import type {
  InventorySkuItem,
  InventorySkuSort,
  InventoryTransactionType,
  StockStatusFilter,
} from '../lib/inventory';
import { formatPrice } from '../lib/productSearch';
import { showToast } from '../lib/toast';

const whiteBtn = 'rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
const blackBtn = 'rounded-xl border border-zinc-950 bg-zinc-950 px-3.5 py-1.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50';
const inputClass = 'rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-900';
const pillInactive = 'rounded-full border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-zinc-900';
const pillActive = 'rounded-full border border-zinc-950 bg-zinc-950 px-3.5 py-1.5 text-xs font-semibold text-white transition';
const actionBtn = 'rounded-xl border border-zinc-200 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-800 whitespace-nowrap transition hover:border-zinc-400';

const STOCK_FILTER_OPTIONS: ComboboxOption[] = [
  { value: 'ALL', label: 'Tất cả mức tồn' },
  { value: 'LOW_STOCK', label: 'Sắp hết hàng' },
  { value: 'OUT_OF_STOCK', label: 'Hết hàng' },
  { value: 'IN_STOCK', label: 'Đủ hàng' },
];

const TX_TYPE_OPTIONS: ComboboxOption[] = [
  { value: '', label: 'Tất cả loại giao dịch' },
  { value: 'STOCK_IN', label: 'Nhập kho' },
  { value: 'ADJUSTMENT', label: 'Kiểm kê' },
  { value: 'ORDER_DEDUCT', label: 'Xuất bán đơn' },
  { value: 'ORDER_CANCEL_RESTOCK', label: 'Hoàn kho hủy đơn' },
];

type ActiveTab = 'skus' | 'transactions';

export function AdminInventory() {
  const { isLoaded, isSignedIn, isAdmin, isStaffOrAdmin, currentUserId, getToken } = useAuthContext();
  const queryClient = useQueryClient();
  const canQuery = isLoaded && isSignedIn && Boolean(isStaffOrAdmin || isAdmin);

  const stockInTitleId = useId();
  const stockInQtyId = useId();
  const stockInNoteId = useId();
  const adjustTitleId = useId();
  const adjustChangeId = useId();
  const adjustReasonId = useId();

  const [tab, setTab] = useState<ActiveTab>('skus');
  const [skuSearchDraft, setSkuSearchDraft] = useState('');
  const [skuQuery, setSkuQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<StockStatusFilter>('ALL');
  const [activeOnly, setActiveOnly] = useState(false);
  const [skuSort, setSkuSort] = useState<InventorySkuSort>('');
  const [skuPage, setSkuPage] = useState(0);

  const [txSearchDraft, setTxSearchDraft] = useState('');
  const [txQuery, setTxQuery] = useState('');
  const [txType, setTxType] = useState<string>('');
  const [txVariantId, setTxVariantId] = useState<number | undefined>(undefined);
  const [txPage, setTxPage] = useState(0);

  const [stockInTarget, setStockInTarget] = useState<InventorySkuItem | null>(null);
  const [stockInQty, setStockInQty] = useState('1');
  const [stockInNote, setStockInNote] = useState('');

  const [adjustTarget, setAdjustTarget] = useState<InventorySkuItem | null>(null);
  const [adjustChange, setAdjustChange] = useState('0');
  const [adjustReason, setAdjustReason] = useState('');

  const [modalError, setModalError] = useState<string | null>(null);

  const skuListQuery = useQuery({
    queryKey: ['inventory-skus', currentUserId ?? 'anon', skuQuery, stockFilter, activeOnly, skuSort, skuPage],
    queryFn: ({ signal }) =>
      fetchInventorySkus(
        getToken,
        {
          query: skuQuery,
          stockFilter,
          activeOnly: activeOnly || undefined,
          sort: skuSort || undefined,
          page: skuPage,
          size: 20,
        },
        signal,
      ),
    enabled: canQuery,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const txListQuery = useQuery({
    queryKey: ['inventory-transactions', currentUserId ?? 'anon', txVariantId ?? 'all', txQuery, txType, txPage],
    queryFn: ({ signal }) =>
      fetchInventoryTransactions(getToken, { variantId: txVariantId, query: txQuery, transactionType: txType, page: txPage, size: 20 }, signal),
    enabled: canQuery && tab === 'transactions',
    placeholderData: keepPreviousData,
    retry: false,
  });

  const stockInMutation = useMutation({
    mutationFn: () => {
      if (!stockInTarget) throw new Error('Chưa chọn SKU');
      const qty = Number(stockInQty);
      return submitStockIn(getToken, {
        variantId: stockInTarget.variantId,
        quantity: qty,
        note: stockInNote.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      const reopenedMsg = res.productReopened ? ' Sản phẩm đã được tự động mở bán lại.' : '';
      showToast({
        kind: 'success',
        text: `Đã nhập +${res.transaction.quantityChange} cho SKU ${res.sku.sku} (tồn mới: ${res.sku.stockQuantity}).${reopenedMsg}`,
      });
      setStockInTarget(null);
      setModalError(null);
      queryClient.invalidateQueries({ queryKey: ['inventory-skus'] });
      queryClient.invalidateQueries({ queryKey: ['inventory-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => setModalError(inventoryError(err)),
  });

  const adjustMutation = useMutation({
    mutationFn: () => {
      if (!adjustTarget) throw new Error('Chưa chọn SKU');
      const delta = Number(adjustChange);
      return submitStockAdjustment(getToken, {
        variantId: adjustTarget.variantId,
        quantityChange: delta,
        reason: adjustReason.trim(),
      });
    },
    onSuccess: (res) => {
      const sign = res.transaction.quantityChange > 0 ? `+${res.transaction.quantityChange}` : `${res.transaction.quantityChange}`;
      showToast({
        kind: 'success',
        text: `Đã điều chỉnh kiểm kê ${sign} cho SKU ${res.sku.sku} (tồn mới: ${res.sku.stockQuantity}).`,
      });
      setAdjustTarget(null);
      setModalError(null);
      queryClient.invalidateQueries({ queryKey: ['inventory-skus'] });
      queryClient.invalidateQueries({ queryKey: ['inventory-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => setModalError(inventoryError(err)),
  });

  function openStockIn(item: InventorySkuItem) {
    setStockInTarget(item);
    setStockInQty('10');
    setStockInNote('');
    setModalError(null);
  }

  function openAdjust(item: InventorySkuItem) {
    setAdjustTarget(item);
    setAdjustChange('-1');
    setAdjustReason('');
    setModalError(null);
  }

  function openHistoryForSku(item: InventorySkuItem) {
    setTxVariantId(item.variantId);
    setTxQuery('');
    setTxSearchDraft('');
    setTxPage(0);
    setTab('transactions');
  }

  function handleSkuSearch(e: FormEvent) {
    e.preventDefault();
    setSkuQuery(skuSearchDraft.trim());
    setSkuPage(0);
  }

  function handleSkuSort(nextSort: string) {
    setSkuSort(nextSort as InventorySkuSort);
    setSkuPage(0);
  }

  function handleTxSearch(e: FormEvent) {
    e.preventDefault();
    setTxQuery(txSearchDraft.trim());
    setTxPage(0);
  }

  function handleStockInSubmit(e: FormEvent) {
    e.preventDefault();
    if (stockInMutation.isPending) return;
    const qty = Number(stockInQty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 100000) {
      setModalError('Số lượng nhập kho phải là số nguyên từ 1 đến 100.000.');
      return;
    }
    setModalError(null);
    stockInMutation.mutate();
  }

  function handleAdjustSubmit(e: FormEvent) {
    e.preventDefault();
    if (adjustMutation.isPending || !adjustTarget) return;
    const delta = Number(adjustChange);
    if (!Number.isInteger(delta) || delta === 0 || delta < -100000 || delta > 100000) {
      setModalError('Số lượng điều chỉnh phải là số nguyên trong khoảng -100.000 đến 100.000 và khác 0.');
      return;
    }
    if (adjustTarget.stockQuantity + delta < 0) {
      setModalError(`Không thể điều chỉnh âm kho (tồn hiện tại: ${adjustTarget.stockQuantity}).`);
      return;
    }
    if (!adjustReason.trim()) {
      setModalError('Lý do điều chỉnh kiểm kê là bắt buộc.');
      return;
    }
    setModalError(null);
    adjustMutation.mutate();
  }

  const skuData = skuListQuery.data;
  const txData = txListQuery.data;
  const adjustPreviewStock = adjustTarget ? adjustTarget.stockQuantity + (Number.isInteger(Number(adjustChange)) ? Number(adjustChange) : 0) : 0;

  return (
    <section className="mx-auto w-full min-w-0 max-w-7xl space-y-5 text-left text-zinc-950">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <h1 className="m-0! text-2xl! font-extrabold! tracking-tight! text-zinc-950!">Quản lý kho hàng</h1>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Chế độ xem kho hàng">
          <button
            type="button"
            aria-pressed={tab === 'skus'}
            className={tab === 'skus' ? pillActive : pillInactive}
            onClick={() => setTab('skus')}
          >
            Tồn kho
          </button>
          <button
            type="button"
            aria-pressed={tab === 'transactions'}
            className={tab === 'transactions' ? pillActive : pillInactive}
            onClick={() => setTab('transactions')}
          >
            Nhật ký biến động kho
          </button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex h-full min-w-0 flex-col justify-between rounded-2xl border border-zinc-200/80 bg-white p-4 text-left">
          <div className="text-xs font-semibold text-zinc-600">Sản phẩm khớp bộ lọc</div>
          <div className="mt-2 text-xl font-extrabold leading-7 tabular-nums text-zinc-950">
            {skuData?.totalElements ?? '—'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setTab('skus');
            setStockFilter('LOW_STOCK');
            setSkuPage(0);
          }}
          className="flex h-full min-w-0 flex-col justify-between rounded-2xl border border-amber-200 bg-amber-50 p-4 text-left transition hover:border-amber-300 hover:bg-amber-100/70"
        >
          <div className="text-xs font-semibold text-amber-800">Sắp hết hàng</div>
          <div className="mt-2 text-xl font-extrabold leading-7 tabular-nums text-amber-900">
            {skuData?.lowStockCount ?? '—'}
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('skus');
            setStockFilter('OUT_OF_STOCK');
            setSkuPage(0);
          }}
          className="flex h-full min-w-0 flex-col justify-between rounded-2xl border border-red-200 bg-red-50 p-4 text-left transition hover:border-red-300 hover:bg-red-100/70"
        >
          <div className="text-xs font-semibold text-red-800">Hết hàng</div>
          <div className="mt-2 text-xl font-extrabold leading-7 tabular-nums text-red-900">
            {skuData?.outOfStockCount ?? '—'}
          </div>
        </button>
      </div>

      {tab === 'skus' && (
        <section className="min-w-0 space-y-4">
          <form onSubmit={handleSkuSearch} className="flex min-w-0 flex-wrap items-center gap-2 rounded-2xl border border-zinc-200/80 bg-white p-3.5">
            <input
              type="text"
              value={skuSearchDraft}
              onChange={(e) => setSkuSearchDraft(e.target.value)}
              placeholder="Tìm theo mã SKU, tên sản phẩm, biến thể..."
              aria-label="Tìm kiếm sản phẩm trong kho"
              className={`${inputClass} min-w-0 basis-full flex-1 sm:basis-56`}
            />
            <Combobox
              ariaLabel="Lọc trạng thái tồn kho"
              value={stockFilter}
              onChange={(nextValue) => {
                setStockFilter(nextValue as StockStatusFilter);
                setSkuPage(0);
              }}
              options={STOCK_FILTER_OPTIONS}
              className="w-[11rem] max-w-full shrink-0"
            />
            <label className="flex items-center gap-1.5 text-sm text-zinc-700">
              <input
                type="checkbox"
                className="accent-zinc-950"
                checked={activeOnly}
                onChange={(e) => {
                  setActiveOnly(e.target.checked);
                  setSkuPage(0);
                }}
              />
              Chỉ hàng đang hoạt động
            </label>
            <button type="submit" className={whiteBtn}>Tìm kiếm</button>
          </form>

          {skuListQuery.isError && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {inventoryError(skuListQuery.error)}
            </div>
          )}

          <div className="min-w-0 overflow-x-auto rounded-2xl border border-zinc-200/80 bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold uppercase text-zinc-600">
                <tr>
                  <SortableHeader
                    label="Sản phẩm"
                    field="name"
                    currentSort={skuSort}
                    defaultDirection="asc"
                    align="left"
                    className="whitespace-nowrap px-3 py-3 text-xs"
                    onSort={handleSkuSort}
                  />
                  <th className="whitespace-nowrap px-3 py-3 text-xs">Danh mục</th>
                  <SortableHeader
                    label="Giá bán"
                    field="price"
                    currentSort={skuSort}
                    defaultDirection="desc"
                    align="right"
                    className="whitespace-nowrap px-3 py-3 text-right text-xs"
                    onSort={handleSkuSort}
                  />
                  <SortableHeader
                    label="Tồn kho"
                    field="stock"
                    currentSort={skuSort}
                    defaultDirection="desc"
                    align="right"
                    className="whitespace-nowrap px-3 py-3 text-right text-xs"
                    onSort={handleSkuSort}
                  />
                  <th className="whitespace-nowrap px-3 py-3 text-xs">Trạng thái</th>
                  <th className="whitespace-nowrap px-3 py-3 text-right text-xs">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {skuListQuery.isLoading && (
                  <tr><td colSpan={6} className="px-3 py-6 text-center text-zinc-500">Đang tải danh sách sản phẩm...</td></tr>
                )}
                {!skuListQuery.isLoading && skuData?.items.length === 0 && (
                  <tr><td colSpan={6} className="px-3 py-6 text-center text-zinc-500">Không có sản phẩm nào phù hợp bộ lọc.</td></tr>
                )}
                {skuData?.items.map((item) => (
                  <tr key={item.variantId} className="hover:bg-zinc-50/60">
                    <td className="min-w-[13rem] px-3 py-3">
                      <div className="text-sm font-medium text-zinc-900">{item.productName}</div>
                      <div className="text-xs text-zinc-600">{item.variantName}</div>
                      <div className="break-all text-xs text-zinc-500">{item.sku}</div>
                    </td>
                    <td className="min-w-[7rem] px-3 py-3">
                      <div className="text-sm text-zinc-800">{item.categoryName}</div>
                      <div className="text-xs text-zinc-500">{item.brandName}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-sm tabular-nums text-zinc-800">
                      {formatPrice(item.salePrice)}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-3 text-right text-sm font-semibold tabular-nums ${
                        item.outOfStock
                          ? 'text-red-700'
                          : item.lowStock
                            ? 'text-amber-700'
                            : 'text-zinc-800'
                      }`}
                    >
                      {item.stockQuantity}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                          item.productStatus === 'ACTIVE'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : item.productStatus === 'OUT_OF_STOCK'
                              ? 'border-red-200 bg-red-50 text-red-700'
                              : 'border-zinc-200 bg-zinc-100 text-zinc-600'
                        }`}
                      >
                        {item.productStatus === 'ACTIVE' ? 'Đang bán' : item.productStatus === 'OUT_OF_STOCK' ? 'Hết hàng' : 'Đã ẩn'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button type="button" className={actionBtn} onClick={() => openStockIn(item)}>
                          Nhập kho
                        </button>
                        <button type="button" className={actionBtn} onClick={() => openAdjust(item)}>
                          Kiểm kê
                        </button>
                        <button type="button" className={actionBtn} onClick={() => openHistoryForSku(item)}>
                          Lịch sử
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {skuData && skuData.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-600">
              <button
                type="button"
                className={whiteBtn}
                disabled={skuPage === 0}
                onClick={() => setSkuPage((p) => Math.max(0, p - 1))}
              >
                Trang trước
              </button>
              <span className="tabular-nums">Trang {skuData.page + 1} / {skuData.totalPages}</span>
              <button
                type="button"
                className={whiteBtn}
                disabled={skuPage + 1 >= skuData.totalPages}
                onClick={() => setSkuPage((p) => p + 1)}
              >
                Trang sau
              </button>
            </div>
          )}
        </section>
      )}

      {tab === 'transactions' && (
        <section className="min-w-0 space-y-4">
          <form onSubmit={handleTxSearch} className="flex min-w-0 flex-wrap items-center gap-2 rounded-2xl border border-zinc-200/80 bg-white p-3.5">
            <input
              type="text"
              value={txSearchDraft}
              onChange={(e) => setTxSearchDraft(e.target.value)}
              placeholder="Tìm theo SKU, sản phẩm, ghi chú..."
              aria-label="Tìm kiếm nhật ký kho"
              className={`${inputClass} min-w-0 basis-full flex-1 sm:basis-56`}
            />
            <Combobox
              ariaLabel="Loại giao dịch kho"
              value={txType}
              onChange={(nextValue) => {
                setTxType(nextValue);
                setTxPage(0);
              }}
              options={TX_TYPE_OPTIONS}
              className="w-[13rem] max-w-full shrink-0"
            />
            {txVariantId && (
              <button
                type="button"
                className={whiteBtn}
                onClick={() => {
                  setTxVariantId(undefined);
                  setTxPage(0);
                }}
              >
                Bỏ lọc sản phẩm
              </button>
            )}
            <button type="submit" className={whiteBtn}>Lọc nhật ký</button>
          </form>

          {txListQuery.isError && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {inventoryError(txListQuery.error)}
            </div>
          )}

          <div className="min-w-0 overflow-x-auto rounded-2xl border border-zinc-200/80 bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold uppercase text-zinc-600">
                <tr>
                  <th className="whitespace-nowrap px-3 py-3 text-xs">Thời gian</th>
                  <th className="whitespace-nowrap px-3 py-3 text-xs">Sản phẩm</th>
                  <th className="whitespace-nowrap px-3 py-3 text-xs">Loại</th>
                  <th className="whitespace-nowrap px-2 py-3 text-right text-xs">Trước</th>
                  <th className="whitespace-nowrap px-2 py-3 text-right text-xs">Thay đổi</th>
                  <th className="whitespace-nowrap px-2 py-3 text-right text-xs">Sau</th>
                  <th className="whitespace-nowrap px-3 py-3 text-xs">Ghi chú / Lý do</th>
                  <th className="whitespace-nowrap px-3 py-3 text-xs">Người thực hiện</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {txListQuery.isLoading && (
                  <tr><td colSpan={8} className="px-3 py-6 text-center text-zinc-500">Đang tải nhật ký...</td></tr>
                )}
                {!txListQuery.isLoading && txData?.items.length === 0 && (
                  <tr><td colSpan={8} className="px-3 py-6 text-center text-zinc-500">Chưa có biến động kho nào.</td></tr>
                )}
                {txData?.items.map((tx) => {
                  const meta = TRANSACTION_TYPE_META[tx.transactionType as InventoryTransactionType] ?? {
                    label: tx.transactionType,
                    badgeClass: 'bg-zinc-100 text-zinc-800 border-zinc-200',
                  };
                  const createdAt = new Date(tx.createdAt);
                  return (
                    <tr key={tx.id} className="hover:bg-zinc-50/60">
                      <td className="px-3 py-3 text-xs tabular-nums">
                        <div className="whitespace-nowrap text-zinc-800">
                          {createdAt.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                        </div>
                        <div className="whitespace-nowrap text-zinc-500">
                          {createdAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </div>
                      </td>
                      <td className="min-w-[12rem] px-3 py-3">
                        <div className="text-sm font-medium text-zinc-900">{tx.productName}</div>
                        <div className="text-xs text-zinc-600">{tx.variantName}</div>
                        <div className="break-all text-xs text-zinc-500">{tx.sku}</div>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`inline-block rounded-full whitespace-nowrap px-2.5 py-0.5 text-xs font-medium border ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 text-right text-sm tabular-nums text-zinc-600">
                        {tx.quantityBefore}
                      </td>
                      <td className={`whitespace-nowrap px-2 py-3 text-right text-sm font-semibold tabular-nums ${tx.quantityChange > 0 ? 'text-green-700' : 'text-red-700'}`}>
                        {tx.quantityChange > 0 ? `+${tx.quantityChange}` : tx.quantityChange}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 text-right text-sm font-semibold tabular-nums text-zinc-900">
                        {tx.quantityAfter}
                      </td>
                      <td className="min-w-[10rem] px-3 py-3 text-xs text-zinc-700">
                        {tx.note || '—'}
                        {tx.orderId ? ` (Đơn #${tx.orderId})` : ''}
                      </td>
                      <td className="px-3 py-3 text-xs text-zinc-600">
                        <div className="font-medium text-zinc-800">{tx.performedByName}</div>
                        <div className="break-all text-zinc-500">{tx.performedByEmail}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {txData && txData.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-600">
              <button
                type="button"
                className={whiteBtn}
                disabled={txPage === 0}
                onClick={() => setTxPage((p) => Math.max(0, p - 1))}
              >
                Trang trước
              </button>
              <span className="tabular-nums">Trang {txData.page + 1} / {txData.totalPages}</span>
              <button
                type="button"
                className={whiteBtn}
                disabled={txPage + 1 >= txData.totalPages}
                onClick={() => setTxPage((p) => p + 1)}
              >
                Trang sau
              </button>
            </div>
          )}
        </section>
      )}

      {/* Stock In Modal */}
      {stockInTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={stockInTitleId}
            className="max-h-[calc(100vh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-200/80 bg-white p-5"
          >
            <h2 id={stockInTitleId} className="mt-0! mx-0! mb-4! text-lg! font-bold! tracking-tight! text-zinc-950!">
              Phiếu nhập kho
            </h2>
            <form onSubmit={handleStockInSubmit} className="space-y-4">
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 text-sm">
                <div className="font-medium text-zinc-900">{stockInTarget.productName} - {stockInTarget.variantName}</div>
                <div className="text-xs text-zinc-500">{stockInTarget.sku}</div>
                <div className="mt-1 text-xs text-zinc-600">
                  Tồn hiện tại: <strong className="tabular-nums text-zinc-900">{stockInTarget.stockQuantity}</strong>
                </div>
              </div>
              {modalError && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  {modalError}
                </div>
              )}
              <div>
                <label htmlFor={stockInQtyId} className="mb-1 block text-sm font-medium text-zinc-700">
                  Số lượng nhập thêm *
                </label>
                <input
                  id={stockInQtyId}
                  type="number"
                  min={1}
                  max={100000}
                  value={stockInQty}
                  onChange={(e) => setStockInQty(e.target.value)}
                  className={`${inputClass} w-full`}
                  required
                />
              </div>
              <div>
                <label htmlFor={stockInNoteId} className="mb-1 block text-sm font-medium text-zinc-700">
                  Ghi chú lô nhập
                </label>
                <textarea
                  id={stockInNoteId}
                  rows={2}
                  maxLength={500}
                  value={stockInNote}
                  onChange={(e) => setStockInNote(e.target.value)}
                  placeholder="VD: Nhập lô NCC Viễn Sơn tháng 12"
                  className={`${inputClass} w-full`}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className={whiteBtn}
                  disabled={stockInMutation.isPending}
                  onClick={() => setStockInTarget(null)}
                >
                  Hủy
                </button>
                <button type="submit" className={blackBtn} disabled={stockInMutation.isPending}>
                  {stockInMutation.isPending ? 'Đang lưu...' : 'Xác nhận nhập kho'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Adjustment Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={adjustTitleId}
            className="max-h-[calc(100vh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-200/80 bg-white p-5"
          >
            <h2 id={adjustTitleId} className="mt-0! mx-0! mb-4! text-lg! font-bold! tracking-tight! text-zinc-950!">
              Phiếu điều chỉnh kiểm kê
            </h2>
            <form onSubmit={handleAdjustSubmit} className="space-y-4">
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 text-sm">
                <div className="font-medium text-zinc-900">{adjustTarget.productName} - {adjustTarget.variantName}</div>
                <div className="text-xs text-zinc-500">{adjustTarget.sku}</div>
                <div className="mt-1 text-xs text-zinc-600">
                  Tồn hiện tại: <strong className="tabular-nums text-zinc-900">{adjustTarget.stockQuantity}</strong> &rarr; Dự kiến sau điều chỉnh:{' '}
                  <strong className={`tabular-nums ${adjustPreviewStock < 0 ? 'text-red-700' : 'text-zinc-900'}`}>
                    {adjustPreviewStock}
                  </strong>
                </div>
              </div>
              {modalError && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  {modalError}
                </div>
              )}
              <div>
                <div className="mb-1 flex items-center gap-1.5">
                  <label htmlFor={adjustChangeId} className="block text-sm font-medium text-zinc-700">
                    Số lượng điều chỉnh *
                  </label>
                  <InfoHint
                    label="Số lượng điều chỉnh"
                    content="Nhập số dương để tăng tồn kho, số âm để giảm."
                  />
                </div>
                <input
                  id={adjustChangeId}
                  type="number"
                  min={-100000}
                  max={100000}
                  value={adjustChange}
                  onChange={(e) => setAdjustChange(e.target.value)}
                  className={`${inputClass} w-full`}
                  required
                />
              </div>
              <div>
                <label htmlFor={adjustReasonId} className="mb-1 block text-sm font-medium text-zinc-700">
                  Lý do điều chỉnh kiểm kê *
                </label>
                <textarea
                  id={adjustReasonId}
                  rows={3}
                  maxLength={500}
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="VD: Hàng lỗi, lệch so với kiểm kê thực tế"
                  className={`${inputClass} w-full`}
                  required
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className={whiteBtn}
                  disabled={adjustMutation.isPending}
                  onClick={() => setAdjustTarget(null)}
                >
                  Hủy
                </button>
                <button type="submit" className={blackBtn} disabled={adjustMutation.isPending}>
                  {adjustMutation.isPending ? 'Đang lưu...' : 'Xác nhận kiểm kê'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
