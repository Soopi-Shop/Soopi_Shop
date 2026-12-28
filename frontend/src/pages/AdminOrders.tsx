import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { InfoHint } from '../components/InfoHint';
import { OrderDetailPanel } from '../components/OrderDetailPanel';
import { useAuthContext } from '../hooks/useAuthContext';
import {
  ALL_ORDER_STATUSES,
  NEXT_ORDER_TRANSITION,
  ORDER_STATUS_BADGE_CLASSES,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  fetchAdminOrderDetail,
  fetchAdminOrders,
  orderError,
  transitionOrderStatus,
} from '../lib/orders';
import type { OrderStatus } from '../lib/orders';
import { showToast } from '../lib/toast';

const btnClass = 'rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

export function AdminOrders() {
  const { getToken, currentUserId } = useAuthContext();
  const queryClient = useQueryClient();
  const transitionNoteId = useId();
  const cancelReasonId = useId();

  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [searchDraft, setSearchDraft] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [transitionNote, setTransitionNote] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [actionValidationError, setActionValidationError] = useState<string | null>(null);

  const ordersQuery = useQuery({
    queryKey: ['admin-orders', currentUserId, statusFilter, query, page],
    queryFn: ({ signal }) => fetchAdminOrders(getToken, { status: statusFilter, query, page, size: 20 }, signal),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const detailQuery = useQuery({
    queryKey: ['admin-order-detail', currentUserId, selectedOrderId],
    queryFn: ({ signal }) => fetchAdminOrderDetail(getToken, selectedOrderId!, signal),
    enabled: selectedOrderId !== null,
    retry: false,
  });

  const transitionMutation = useMutation({
    mutationFn: ({ orderId, status, note }: { orderId: number; status: OrderStatus; note?: string }) =>
      transitionOrderStatus(getToken, orderId, status, note),
    onSuccess: (updated) => {
      setTransitionNote('');
      setCancelReason('');
      setActionValidationError(null);
      showToast({
        kind: 'success',
        text: `Đã cập nhật đơn ${updated.orderCode} sang trạng thái ${ORDER_STATUS_LABELS[updated.status]}.`,
      });
      queryClient.setQueryData(['admin-order-detail', currentUserId, updated.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory-skus'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory-transactions'] });
    },
  });

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    setQuery(searchDraft.trim());
    setPage(0);
  }

  function selectOrder(id: number) {
    if (transitionMutation.isPending) return;
    setSelectedOrderId(id);
    setTransitionNote('');
    setCancelReason('');
    setActionValidationError(null);
    transitionMutation.reset();
  }

  function handleAdvance(nextStatus: OrderStatus) {
    if (transitionMutation.isPending || !detailQuery.data) return;
    if (transitionNote.trim().length > 500) {
      setActionValidationError('Ghi chú tối đa 500 ký tự.');
      return;
    }
    setActionValidationError(null);
    transitionMutation.mutate({
      orderId: detailQuery.data.id,
      status: nextStatus,
      note: transitionNote.trim() || undefined,
    });
  }

  function handleAdminCancel(e: FormEvent) {
    e.preventDefault();
    if (transitionMutation.isPending || !detailQuery.data) return;
    const reason = cancelReason.trim();
    if (!reason || reason.length > 500) {
      setActionValidationError('Vui lòng nhập lý do hủy đơn (1 đến 500 ký tự).');
      return;
    }
    setActionValidationError(null);
    transitionMutation.mutate({
      orderId: detailQuery.data.id,
      status: 'CANCELLED',
      note: reason,
    });
  }

  const pageData = ordersQuery.data;
  if (pageData && !ordersQuery.isPlaceholderData && page > 0) {
    const maxValidPage = Math.max(0, pageData.totalPages - 1);
    if (page > maxValidPage) {
      setPage(maxValidPage);
    }
  }
  const detail = detailQuery.data;
  const nextTransition = detail ? NEXT_ORDER_TRANSITION[detail.status] : null;
  const isTerminal = detail ? (detail.status === 'COMPLETED' || detail.status === 'CANCELLED') : false;

  return (
    <section className="mx-auto max-w-7xl space-y-5 text-left text-zinc-950">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0! text-2xl! font-extrabold! tracking-tight! text-zinc-950!">Quản lý đơn hàng</h1>
        <form onSubmit={handleSearch} className="flex flex-wrap gap-2">
          <input
            type="search"
            placeholder="Tìm mã đơn, tên, SĐT..."
            className="rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm text-zinc-900 outline-none focus:border-zinc-900"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
          />
          <button type="submit" className={btnClass}>Tìm kiếm</button>
        </form>
      </div>

      <div className="flex flex-wrap gap-2 rounded-2xl border border-zinc-200/80 bg-white p-3" role="group" aria-label="Lọc trạng thái đơn hàng quản trị">
        <button
          type="button"
          aria-pressed={statusFilter === ''}
          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${statusFilter === '' ? 'bg-zinc-950 text-white' : 'border border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-900 hover:bg-white'}`}
          onClick={() => { setStatusFilter(''); setPage(0); }}
        >
          Tất cả
        </button>
        {ALL_ORDER_STATUSES.map((st) => (
          <button
            key={st}
            type="button"
            aria-pressed={statusFilter === st}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${statusFilter === st ? 'bg-zinc-950 text-white' : 'border border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-900 hover:bg-white'}`}
            onClick={() => { setStatusFilter(st); setPage(0); }}
          >
            {ORDER_STATUS_LABELS[st]}
          </button>
        ))}
      </div>

      {ordersQuery.isPending && <p role="status">Đang tải danh sách đơn hàng...</p>}
      {ordersQuery.isError && (
        <div role="alert" className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">
          <p>{orderError(ordersQuery.error)}</p>
          <button type="button" className={btnClass} onClick={() => { void ordersQuery.refetch(); }}>Thử lại</button>
        </div>
      )}

      {pageData && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-3">
            {pageData.items.length === 0 ? (
              <p className="rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-600">Không tìm thấy đơn hàng phù hợp.</p>
            ) : (
              <ul className="space-y-2">
                {pageData.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={transitionMutation.isPending}
                      onClick={() => selectOrder(item.id)}
                      className={`w-full rounded-2xl border bg-white p-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        selectedOrderId === item.id ? 'border-zinc-950 bg-zinc-50 ring-1 ring-zinc-950/10' : 'border-zinc-200/80 hover:border-zinc-400'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 break-all font-semibold">{item.orderCode}</span>
                        <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${ORDER_STATUS_BADGE_CLASSES[item.status]}`}>
                          {ORDER_STATUS_LABELS[item.status]}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-700">{item.recipientName} · {item.recipientPhone}</p>
                      <div className="mt-1 flex items-center justify-between text-xs text-zinc-600">
                        <span>{item.paymentMethod} · {PAYMENT_STATUS_LABELS[item.paymentStatus] ?? item.paymentStatus}</span>
                        <strong className="text-sm text-zinc-900">{money.format(item.finalTotal)} ₫</strong>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {(pageData.totalPages > 1 || page > 0) && (
              <div className="flex items-center justify-between pt-2 text-sm">
                <button type="button" className={btnClass} disabled={page <= 0} onClick={() => setPage((p) => p - 1)}>
                  Trang trước
                </button>
                <span>Trang {page + 1} / {Math.max(1, pageData.totalPages)}</span>
                <button
                  type="button"
                  className={btnClass}
                  disabled={page + 1 >= pageData.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Trang sau
                </button>
              </div>
            )}
          </div>

          <div className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5">
            {selectedOrderId === null && (
              <p className="text-sm text-zinc-600">Chọn một đơn hàng để xem chi tiết.</p>
            )}
            {selectedOrderId !== null && detailQuery.isPending && (
              <p role="status">Đang tải chi tiết đơn hàng...</p>
            )}
            {selectedOrderId !== null && detailQuery.isError && (
              <p role="alert" className="text-red-700">{orderError(detailQuery.error)}</p>
            )}
            {detail && (
              <div className="space-y-6">
                <OrderDetailPanel order={detail} />

                <div className="space-y-4 border-t border-zinc-200 pt-6">
                  <h3 className="font-semibold text-zinc-900">Điều phối đơn hàng</h3>
                  {isTerminal ? (
                    <p role="status" className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-700">
                      Đơn hàng đã ở trạng thái kết thúc (<strong>{ORDER_STATUS_LABELS[detail.status]}</strong>), không thể chuyển đổi trạng thái.
                    </p>
                  ) : (
                    <>
                      {nextTransition && (
                        <div className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-4">
                          <div className="space-y-2">
                            <label htmlFor={transitionNoteId} className="block text-sm font-medium text-zinc-700">
                              Ghi chú chuyển trạng thái (tùy chọn)
                            </label>
                            <input
                              id={transitionNoteId}
                              type="text"
                              maxLength={500}
                              className="block w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-900"
                              placeholder="VD: Đã kiểm tra thanh toán / Đã bàn giao vận chuyển"
                              value={transitionNote}
                              onChange={(e) => { setTransitionNote(e.target.value); setActionValidationError(null); transitionMutation.reset(); }}
                            />
                          </div>
                          <button
                            type="button"
                            disabled={transitionMutation.isPending}
                            onClick={() => handleAdvance(nextTransition.status)}
                            className="rounded-xl border border-blue-600 bg-white px-4 py-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {transitionMutation.isPending ? 'Đang cập nhật...' : nextTransition.label}
                          </button>
                        </div>
                      )}

                      <form onSubmit={handleAdminCancel} className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-4">
                        <div className="space-y-2">
                          <div className="flex items-center gap-1.5">
                            <label htmlFor={cancelReasonId} className="block text-sm font-medium text-zinc-700">
                              Lý do hủy đơn (bắt buộc)
                            </label>
                            <InfoHint
                              label="Hủy đơn hàng"
                              content="Hủy đơn sẽ hoàn lại tồn kho và lượt dùng voucher. Đơn đã thanh toán chuyển sang Đã hoàn tiền, đơn chưa thanh toán chuyển sang Thất bại / Đã hủy."
                            />
                          </div>
                          <input
                            id={cancelReasonId}
                            type="text"
                            maxLength={500}
                            required
                            className="block w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-900"
                            placeholder="Nhập lý do hủy đơn..."
                            value={cancelReason}
                            onChange={(e) => { setCancelReason(e.target.value); setActionValidationError(null); transitionMutation.reset(); }}
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={transitionMutation.isPending}
                          className="rounded-xl border border-red-600 bg-white px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Hủy đơn hàng
                        </button>
                      </form>

                      {(actionValidationError || transitionMutation.isError) && (
                        <p role="alert" className="text-sm text-red-700">
                          {actionValidationError ?? orderError(transitionMutation.error)}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
