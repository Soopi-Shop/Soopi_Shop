import { useState } from 'react';
import type { FormEvent } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { OrderDetailPanel } from '../components/OrderDetailPanel';
import { useAuthContext } from '../hooks/useAuthContext';
import {
  ALL_ORDER_STATUSES,
  ORDER_STATUS_BADGE_CLASSES,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  cancelCustomerOrder,
  fetchCustomerOrderDetail,
  fetchCustomerOrders,
  orderError,
} from '../lib/orders';
import type { OrderStatus } from '../lib/orders';

const btnClass = 'rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 disabled:cursor-not-allowed disabled:opacity-50';
const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

const CANCEL_PRESETS = [
  'Thay đổi địa chỉ nhận hàng',
  'Muốn đổi sản phẩm / biến thể khác',
  'Đặt nhầm số lượng',
  'Không còn nhu cầu mua',
];

export function CustomerOrders() {
  const { getToken, isLoaded, isSignedIn, role, currentUserId, profileError } = useAuthContext();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [page, setPage] = useState(0);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelValidationError, setCancelValidationError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const isNonCustomerSignedIn = isLoaded && isSignedIn && role != null && role !== 'CUSTOMER';
  const canLoad = isLoaded && isSignedIn && !profileError && (role === undefined || role === 'CUSTOMER');

  const ordersQuery = useQuery({
    queryKey: ['customer-orders', currentUserId, statusFilter, page],
    queryFn: ({ signal }) => fetchCustomerOrders(getToken, { status: statusFilter, page, size: 10 }, signal),
    enabled: canLoad,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const detailQuery = useQuery({
    queryKey: ['customer-order-detail', currentUserId, selectedOrderId],
    queryFn: ({ signal }) => fetchCustomerOrderDetail(getToken, selectedOrderId!, signal),
    enabled: canLoad && selectedOrderId !== null,
    retry: false,
  });

  const cancelMutation = useMutation({
    mutationFn: ({ orderId, reason }: { orderId: number; reason: string }) =>
      cancelCustomerOrder(getToken, orderId, reason),
    onSuccess: (updated) => {
      setShowCancelForm(false);
      setCancelReason('');
      setCancelValidationError(null);
      setFeedback(
        updated.paymentStatus === 'REFUNDED'
          ? `Đã hủy đơn hàng ${updated.orderCode}. Yêu cầu hoàn tiền đã được ghi nhận.`
          : `Đã hủy đơn hàng ${updated.orderCode} thành công.`,
      );
      queryClient.setQueryData(['customer-order-detail', currentUserId, updated.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['customer-orders'] });
    },
  });

  function selectOrder(id: number) {
    if (cancelMutation.isPending) return;
    setSelectedOrderId(id);
    setShowCancelForm(false);
    setCancelReason('');
    setCancelValidationError(null);
    setFeedback(null);
    cancelMutation.reset();
  }

  function handleCancelSubmit(e: FormEvent) {
    e.preventDefault();
    if (cancelMutation.isPending || !detailQuery.data) return;
    const trimmed = cancelReason.trim();
    if (!trimmed || trimmed.length > 500) {
      setCancelValidationError('Vui lòng nhập lý do hủy đơn (từ 1 đến 500 ký tự).');
      return;
    }
    setCancelValidationError(null);
    cancelMutation.mutate({ orderId: detailQuery.data.id, reason: trimmed });
  }

  if (!isLoaded) return <p role="status">Đang kiểm tra phiên đăng nhập...</p>;
  if (!isSignedIn) {
    return (
      <section className="mx-auto max-w-4xl space-y-4 rounded-lg bg-white p-6 text-gray-900">
        <h1 className="m-0! text-2xl! font-bold! text-gray-900!">Đơn hàng của tôi</h1>
        <p role="status">Vui lòng đăng nhập để xem lịch sử đơn hàng của bạn.</p>
      </section>
    );
  }
  if (isNonCustomerSignedIn) {
    return (
      <section className="mx-auto max-w-4xl space-y-4 rounded-lg bg-white p-6 text-gray-900">
        <h1 className="m-0! text-2xl! font-bold! text-gray-900!">Đơn hàng của tôi</h1>
        <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-4 text-amber-900">
          Chỉ tài khoản khách hàng (Customer) mới có lịch sử mua hàng cá nhân. Nhân viên/Quản trị vui lòng dùng mục Quản lý đơn hàng trong trang Quản trị.
        </p>
        <Link className="underline" to="/admin/orders">Đi tới Quản lý đơn hàng</Link>
      </section>
    );
  }
  if (profileError) return <p role="alert" className="text-red-700">{profileError}</p>;

  const pageData = ordersQuery.data;
  if (pageData && !ordersQuery.isPlaceholderData && page > 0) {
    const maxValidPage = Math.max(0, pageData.totalPages - 1);
    if (page > maxValidPage) {
      setPage(maxValidPage);
    }
  }
  const detail = detailQuery.data;

  return (
    <section className="mx-auto max-w-6xl space-y-5 rounded-lg bg-white p-4 text-left text-gray-900 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0! text-2xl! font-bold! text-gray-900!">Đơn hàng của tôi</h1>
        <Link className="text-sm underline" to="/products">Tiếp tục mua sắm</Link>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc trạng thái đơn hàng">
        <button
          type="button"
          aria-pressed={statusFilter === ''}
          className={`${btnClass} ${statusFilter === '' ? 'bg-gray-900! text-white!' : ''}`}
          onClick={() => { setStatusFilter(''); setPage(0); }}
        >
          Tất cả
        </button>
        {ALL_ORDER_STATUSES.map((st) => (
          <button
            key={st}
            type="button"
            aria-pressed={statusFilter === st}
            className={`${btnClass} ${statusFilter === st ? 'bg-gray-900! text-white!' : ''}`}
            onClick={() => { setStatusFilter(st); setPage(0); }}
          >
            {ORDER_STATUS_LABELS[st]}
          </button>
        ))}
      </div>

      {feedback && (
        <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">
          {feedback}
        </p>
      )}

      {ordersQuery.isPending && <p role="status">Đang tải danh sách đơn hàng...</p>}
      {ordersQuery.isError && (
        <div role="alert" className="space-y-2 rounded border border-red-200 bg-red-50 p-4 text-red-800">
          <p>{orderError(ordersQuery.error)}</p>
          <button type="button" className={btnClass} onClick={() => { void ordersQuery.refetch(); }}>Thử lại</button>
        </div>
      )}

      {pageData && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <div className="space-y-3">
            {pageData.items.length === 0 ? (
              <p className="rounded border p-4 text-sm text-gray-600">Chưa có đơn hàng nào khớp bộ lọc hiện tại.</p>
            ) : (
              <ul className="space-y-2">
                {pageData.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={cancelMutation.isPending}
                      onClick={() => selectOrder(item.id)}
                      className={`w-full rounded border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        selectedOrderId === item.id ? 'border-blue-600 bg-blue-50/40' : 'border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 break-all font-semibold">{item.orderCode}</span>
                        <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${ORDER_STATUS_BADGE_CLASSES[item.status]}`}>
                          {ORDER_STATUS_LABELS[item.status]}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-gray-600">
                        <span>{item.paymentMethod} · {PAYMENT_STATUS_LABELS[item.paymentStatus] ?? item.paymentStatus}</span>
                        <strong className="text-sm text-gray-900">{money.format(item.finalTotal)} ₫</strong>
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

          <div className="rounded border p-4">
            {selectedOrderId === null && (
              <p className="text-sm text-gray-600">Chọn một đơn hàng ở danh sách bên trái để xem chi tiết, giá snapshot và lịch sử trạng thái.</p>
            )}
            {selectedOrderId !== null && detailQuery.isPending && (
              <p role="status">Đang tải chi tiết đơn hàng...</p>
            )}
            {selectedOrderId !== null && detailQuery.isError && (
              <p role="alert" className="text-red-700">{orderError(detailQuery.error)}</p>
            )}
            {detail && (
              <div className="space-y-5">
                <OrderDetailPanel order={detail} showReviewLinks />

                <div className="border-t pt-4">
                  {detail.status === 'PENDING' && !showCancelForm && (
                    <button
                      type="button"
                      className="rounded border border-red-300 bg-red-50 px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-100"
                      onClick={() => setShowCancelForm(true)}
                    >
                      Hủy đơn hàng
                    </button>
                  )}

                  {detail.status === 'PENDING' && showCancelForm && (
                    <form onSubmit={handleCancelSubmit} className="space-y-3 rounded border border-red-200 bg-red-50/40 p-4">
                      <h3 className="font-semibold text-red-900">Xác nhận hủy đơn {detail.orderCode}</h3>
                      <div className="flex flex-wrap gap-2">
                        {CANCEL_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className="rounded border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-800 hover:bg-gray-100"
                            onClick={() => { setCancelReason(preset); setCancelValidationError(null); cancelMutation.reset(); }}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <label className="block space-y-1 text-sm">
                        <span>Lý do hủy đơn (bắt buộc)</span>
                        <textarea
                          className="w-full rounded border border-gray-300 bg-white p-2 text-gray-900"
                          rows={2}
                          maxLength={500}
                          required
                          value={cancelReason}
                          onChange={(e) => { setCancelReason(e.target.value); setCancelValidationError(null); cancelMutation.reset(); }}
                        />
                      </label>
                      {(cancelValidationError || cancelMutation.isError) && (
                        <p role="alert" className="text-sm text-red-700">
                          {cancelValidationError ?? orderError(cancelMutation.error)}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="submit"
                          disabled={cancelMutation.isPending}
                          className="rounded bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                        >
                          {cancelMutation.isPending ? 'Đang hủy...' : 'Xác nhận hủy đơn'}
                        </button>
                        <button
                          type="button"
                          className={btnClass}
                          disabled={cancelMutation.isPending}
                          onClick={() => { setShowCancelForm(false); setCancelValidationError(null); }}
                        >
                          Đóng
                        </button>
                      </div>
                    </form>
                  )}

                  {(detail.status === 'CONFIRMED' || detail.status === 'PROCESSING' || detail.status === 'SHIPPING') && (
                    <div className="space-y-2 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Đơn hàng đang ở trạng thái <strong>{ORDER_STATUS_LABELS[detail.status]}</strong> nên đã khóa tính năng tự hủy. Vui lòng liên hệ nhân viên hỗ trợ nếu cần xử lý.
                        </span>
                        <button type="button" className={btnClass} disabled>
                          Hủy đơn hàng (Đã khóa)
                        </button>
                      </div>
                    </div>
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
