import { useState } from 'react';
import type { FormEvent } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  InventoryTransactionType,
  StockStatusFilter,
} from '../lib/inventory';
import { formatPrice } from '../lib/productSearch';

const control = 'rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-50';
const primaryBtn = 'rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50';

type ActiveTab = 'skus' | 'transactions';

export function AdminInventory() {
  const { isLoaded, isSignedIn, isAdmin, isStaffOrAdmin, currentUserId, getToken } = useAuthContext();
  const queryClient = useQueryClient();
  const canQuery = isLoaded && isSignedIn && Boolean(isStaffOrAdmin || isAdmin);

  const [tab, setTab] = useState<ActiveTab>('skus');
  const [skuSearchDraft, setSkuSearchDraft] = useState('');
  const [skuQuery, setSkuQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<StockStatusFilter>('ALL');
  const [activeOnly, setActiveOnly] = useState(false);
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

  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const skuListQuery = useQuery({
    queryKey: ['inventory-skus', currentUserId ?? 'anon', skuQuery, stockFilter, activeOnly, skuPage],
    queryFn: ({ signal }) =>
      fetchInventorySkus(getToken, { query: skuQuery, stockFilter, activeOnly: activeOnly || undefined, page: skuPage, size: 20 }, signal),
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
      const reopenedMsg = res.productReopened ? ' Sản phẩm đã được tự động mở bán lại (ACTIVE).' : '';
      setFeedback({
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
      setFeedback({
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Quản trị kho hàng (BF-07)</h1>
          <p className="text-sm text-gray-600">
            Theo dõi tồn kho SKU, cảnh báo sắp hết hàng, lập phiếu nhập kho và điều chỉnh kiểm kê.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            className={tab === 'skus' ? primaryBtn : control}
            onClick={() => setTab('skus')}
          >
            Tồn kho SKU
          </button>
          <button
            type="button"
            className={tab === 'transactions' ? primaryBtn : control}
            onClick={() => setTab('transactions')}
          >
            Nhật ký biến động kho
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between rounded border px-4 py-2 text-sm ${
            feedback.kind === 'success'
              ? 'border-green-200 bg-green-50 text-green-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" className="ml-4 font-semibold underline" onClick={() => setFeedback(null)}>
            Đóng
          </button>
        </div>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border bg-white p-4">
          <div className="text-xs font-medium uppercase text-gray-500">Tổng SKU khớp bộ lọc</div>
          <div className="mt-1 text-2xl font-bold text-gray-900">{skuData?.totalElements ?? '—'}</div>
        </div>
        <button
          type="button"
          onClick={() => {
            setTab('skus');
            setStockFilter('LOW_STOCK');
            setSkuPage(0);
          }}
          className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-left hover:bg-amber-100"
        >
          <div className="text-xs font-medium uppercase text-amber-800">Sắp hết hàng (&le; ngưỡng)</div>
          <div className="mt-1 text-2xl font-bold text-amber-900">{skuData?.lowStockCount ?? '—'}</div>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('skus');
            setStockFilter('OUT_OF_STOCK');
            setSkuPage(0);
          }}
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-left hover:bg-red-100"
        >
          <div className="text-xs font-medium uppercase text-red-800">Hết hàng (= 0)</div>
          <div className="mt-1 text-2xl font-bold text-red-900">{skuData?.outOfStockCount ?? '—'}</div>
        </button>
      </div>

      {tab === 'skus' && (
        <section className="space-y-4">
          <form onSubmit={handleSkuSearch} className="flex flex-wrap items-center gap-2 rounded-lg border bg-white p-3">
            <input
              type="text"
              value={skuSearchDraft}
              onChange={(e) => setSkuSearchDraft(e.target.value)}
              placeholder="Tìm theo mã SKU, tên sản phẩm, biến thể..."
              className="min-w-[240px] flex-1 rounded border border-gray-300 px-3 py-1.5 text-sm"
            />
            <select
              value={stockFilter}
              onChange={(e) => {
                setStockFilter(e.target.value as StockStatusFilter);
                setSkuPage(0);
              }}
              className={control}
              aria-label="Lọc trạng thái tồn kho"
            >
              <option value="ALL">Tất cả mức tồn</option>
              <option value="LOW_STOCK">Sắp hết hàng (&le; ngưỡng, mặc định 5)</option>
              <option value="OUT_OF_STOCK">Hết hàng (= 0)</option>
              <option value="IN_STOCK">Đủ hàng (&gt; ngưỡng)</option>
            </select>
            <label className="flex items-center gap-1.5 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={activeOnly}
                onChange={(e) => {
                  setActiveOnly(e.target.checked);
                  setSkuPage(0);
                }}
              />
              Chỉ SKU đang hoạt động
            </label>
            <button type="submit" className={primaryBtn}>Tìm kiếm</button>
          </form>

          {skuListQuery.isError && (
            <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {inventoryError(skuListQuery.error)}
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border bg-white">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-left text-xs font-semibold uppercase text-gray-600">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Sản phẩm / Biến thể</th>
                  <th className="px-4 py-3">Danh mục / Hãng</th>
                  <th className="px-4 py-3 text-right">Giá bán</th>
                  <th className="px-4 py-3 text-right">Tồn kho</th>
                  <th className="px-4 py-3 text-right">Ngưỡng</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {skuListQuery.isLoading && (
                  <tr><td colSpan={8} className="px-4 py-6 text-center text-gray-500">Đang tải danh sách SKU...</td></tr>
                )}
                {!skuListQuery.isLoading && skuData?.items.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-6 text-center text-gray-500">Không có SKU nào phù hợp bộ lọc.</td></tr>
                )}
                {skuData?.items.map((item) => (
                  <tr key={item.variantId} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-gray-900">{item.sku}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{item.productName}</div>
                      <div className="text-xs text-gray-500">{item.variantName}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600">
                      {item.categoryName} &bull; {item.brandName}
                    </td>
                    <td className="px-4 py-3 text-right text-gray-800">{formatPrice(item.salePrice)}</td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-xs font-bold ${
                          item.outOfStock
                            ? 'bg-red-100 text-red-800'
                            : item.lowStock
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-green-100 text-green-800'
                        }`}
                      >
                        {item.stockQuantity}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-gray-500">{item.lowStockThreshold}</td>
                    <td className="px-4 py-3 text-xs">
                      <span
                        className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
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
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button type="button" className={control} onClick={() => openStockIn(item)}>
                          + Nhập kho
                        </button>
                        <button type="button" className={control} onClick={() => openAdjust(item)}>
                          Kiểm kê
                        </button>
                        <button type="button" className={control} onClick={() => openHistoryForSku(item)}>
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
            <div className="flex items-center justify-between text-sm text-gray-600">
              <span>Trang {skuData.page + 1} / {skuData.totalPages} ({skuData.totalElements} SKU)</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={control}
                  disabled={skuPage === 0}
                  onClick={() => setSkuPage((p) => Math.max(0, p - 1))}
                >
                  Trước
                </button>
                <button
                  type="button"
                  className={control}
                  disabled={skuPage + 1 >= skuData.totalPages}
                  onClick={() => setSkuPage((p) => p + 1)}
                >
                  Sau
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === 'transactions' && (
        <section className="space-y-4">
          <form onSubmit={handleTxSearch} className="flex flex-wrap items-center gap-2 rounded-lg border bg-white p-3">
            <input
              type="text"
              value={txSearchDraft}
              onChange={(e) => setTxSearchDraft(e.target.value)}
              placeholder="Tìm theo SKU, sản phẩm, ghi chú..."
              className="min-w-[240px] flex-1 rounded border border-gray-300 px-3 py-1.5 text-sm"
            />
            <select
              value={txType}
              onChange={(e) => {
                setTxType(e.target.value);
                setTxPage(0);
              }}
              className={control}
              aria-label="Loại giao dịch kho"
            >
              <option value="">Tất cả loại giao dịch</option>
              <option value="STOCK_IN">Nhập kho (STOCK_IN)</option>
              <option value="ADJUSTMENT">Kiểm kê (ADJUSTMENT)</option>
              <option value="ORDER_DEDUCT">Xuất bán đơn (ORDER_DEDUCT)</option>
              <option value="ORDER_CANCEL_RESTOCK">Hoàn kho hủy đơn (ORDER_CANCEL_RESTOCK)</option>
            </select>
            {txVariantId && (
              <button
                type="button"
                className={control}
                onClick={() => {
                  setTxVariantId(undefined);
                  setTxPage(0);
                }}
              >
                Bỏ lọc SKU #{txVariantId}
              </button>
            )}
            <button type="submit" className={primaryBtn}>Lọc nhật ký</button>
          </form>

          {txListQuery.isError && (
            <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {inventoryError(txListQuery.error)}
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border bg-white">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-left text-xs font-semibold uppercase text-gray-600">
                <tr>
                  <th className="px-4 py-3">Thời gian</th>
                  <th className="px-4 py-3">SKU &amp; Sản phẩm</th>
                  <th className="px-4 py-3">Loại</th>
                  <th className="px-4 py-3 text-right">Trước</th>
                  <th className="px-4 py-3 text-right">Thay đổi</th>
                  <th className="px-4 py-3 text-right">Sau</th>
                  <th className="px-4 py-3">Ghi chú / Lý do</th>
                  <th className="px-4 py-3">Người thực hiện</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {txListQuery.isLoading && (
                  <tr><td colSpan={8} className="px-4 py-6 text-center text-gray-500">Đang tải nhật ký...</td></tr>
                )}
                {!txListQuery.isLoading && txData?.items.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-6 text-center text-gray-500">Chưa có biến động kho nào.</td></tr>
                )}
                {txData?.items.map((tx) => {
                  const meta = TRANSACTION_TYPE_META[tx.transactionType as InventoryTransactionType] ?? {
                    label: tx.transactionType,
                    badgeClass: 'bg-gray-100 text-gray-800 border-gray-200',
                  };
                  return (
                    <tr key={tx.id} className="hover:bg-gray-50">
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-600">
                        {new Date(tx.createdAt).toLocaleString('vi-VN')}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold text-gray-900">{tx.sku}</div>
                        <div className="text-xs text-gray-600">{tx.productName} ({tx.variantName})</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block rounded border px-2 py-0.5 text-xs font-medium ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-gray-600">{tx.quantityBefore}</td>
                      <td className={`px-4 py-3 text-right font-semibold ${tx.quantityChange > 0 ? 'text-green-700' : 'text-red-700'}`}>
                        {tx.quantityChange > 0 ? `+${tx.quantityChange}` : tx.quantityChange}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-gray-900">{tx.quantityAfter}</td>
                      <td className="px-4 py-3 text-xs text-gray-700">
                        {tx.note || '—'}
                        {tx.orderId ? ` (Đơn #${tx.orderId})` : ''}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600">
                        <div>{tx.performedByName}</div>
                        <div className="text-gray-400">{tx.performedByEmail}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {txData && txData.totalPages > 1 && (
            <div className="flex items-center justify-between text-sm text-gray-600">
              <span>Trang {txData.page + 1} / {txData.totalPages} ({txData.totalElements} giao dịch)</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={control}
                  disabled={txPage === 0}
                  onClick={() => setTxPage((p) => Math.max(0, p - 1))}
                >
                  Trước
                </button>
                <button
                  type="button"
                  className={control}
                  disabled={txPage + 1 >= txData.totalPages}
                  onClick={() => setTxPage((p) => p + 1)}
                >
                  Sau
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Stock In Modal */}
      {stockInTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={handleStockInSubmit} className="w-full max-w-md space-y-4 rounded-lg bg-white p-5 shadow-lg">
            <h2 className="text-lg font-bold text-gray-900">Phiếu nhập kho (Stock In)</h2>
            <div className="rounded bg-gray-50 p-3 text-sm">
              <div className="font-mono text-xs font-semibold text-gray-700">{stockInTarget.sku}</div>
              <div className="font-medium text-gray-900">{stockInTarget.productName} - {stockInTarget.variantName}</div>
              <div className="mt-1 text-xs text-gray-600">Tồn hiện tại: <strong>{stockInTarget.stockQuantity}</strong></div>
            </div>
            {modalError && <div className="rounded bg-red-50 p-2 text-xs text-red-700">{modalError}</div>}
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Số lượng nhập thêm *</label>
              <input
                type="number"
                min={1}
                max={100000}
                value={stockInQty}
                onChange={(e) => setStockInQty(e.target.value)}
                className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Ghi chú lô nhập</label>
              <textarea
                rows={2}
                maxLength={500}
                value={stockInNote}
                onChange={(e) => setStockInNote(e.target.value)}
                placeholder="VD: Nhập lô NCC Viễn Sơn tháng 12"
                className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className={control} onClick={() => setStockInTarget(null)}>Hủy</button>
              <button type="submit" className={primaryBtn} disabled={stockInMutation.isPending}>
                {stockInMutation.isPending ? 'Đang lưu...' : 'Xác nhận nhập kho'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Adjustment Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={handleAdjustSubmit} className="w-full max-w-md space-y-4 rounded-lg bg-white p-5 shadow-lg">
            <h2 className="text-lg font-bold text-gray-900">Phiếu điều chỉnh kiểm kê</h2>
            <div className="rounded bg-gray-50 p-3 text-sm">
              <div className="font-mono text-xs font-semibold text-gray-700">{adjustTarget.sku}</div>
              <div className="font-medium text-gray-900">{adjustTarget.productName} - {adjustTarget.variantName}</div>
              <div className="mt-1 text-xs text-gray-600">
                Tồn hiện tại: <strong>{adjustTarget.stockQuantity}</strong> &rarr; Dự kiến sau điều chỉnh:{' '}
                <strong className={adjustPreviewStock < 0 ? 'text-red-700' : 'text-gray-900'}>
                  {adjustPreviewStock}
                </strong>
              </div>
            </div>
            {modalError && <div className="rounded bg-red-50 p-2 text-xs text-red-700">{modalError}</div>}
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">
                Số lượng điều chỉnh (+ tăng / - giảm, khác 0) *
              </label>
              <input
                type="number"
                min={-100000}
                max={100000}
                value={adjustChange}
                onChange={(e) => setAdjustChange(e.target.value)}
                className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Lý do điều chỉnh kiểm kê *</label>
              <textarea
                rows={3}
                maxLength={500}
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Bắt buộc nhập lý do (VD: Hàng lỗi không thể bán, lệch kiểm kê thực tế...)"
                className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm"
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className={control} onClick={() => setAdjustTarget(null)}>Hủy</button>
              <button type="submit" className={primaryBtn} disabled={adjustMutation.isPending}>
                {adjustMutation.isPending ? 'Đang lưu...' : 'Xác nhận kiểm kê'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
