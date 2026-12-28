import { Link } from 'react-router-dom';
import {
  ORDER_STATUS_BADGE_CLASSES,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from '../lib/orders';
import type { OrderDetail } from '../lib/orders';

const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

function formatDateTime(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('vi-VN');
}

interface OrderDetailPanelProps {
  order: OrderDetail;
  showReviewLinks?: boolean;
}

export function OrderDetailPanel({ order, showReviewLinks = false }: OrderDetailPanelProps) {
  return (
    <div className="min-w-0 space-y-6 text-sm text-zinc-900">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-zinc-200 pb-3">
        <div className="min-w-0">
          <h2 className="m-0! break-all text-xl! font-bold! text-zinc-900!">Đơn hàng {order.orderCode}</h2>
          <p className="text-xs text-zinc-600">Đặt lúc {formatDateTime(order.createdAt)}</p>
        </div>
        <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${ORDER_STATUS_BADGE_CLASSES[order.status]}`}>
          {ORDER_STATUS_LABELS[order.status]}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-zinc-200/80 bg-white p-4">
          <h3 className="mb-3 font-semibold text-zinc-900">Thông tin giao hàng</h3>
          <div className="space-y-2">
            <p><strong>{order.recipientName}</strong> · {order.recipientPhone}</p>
            <p>{order.shippingAddress}</p>
            {order.note && <p className="text-zinc-600">Ghi chú: {order.note}</p>}
          </div>
        </div>
        <div className="rounded-2xl border border-zinc-200/80 bg-white p-4">
          <h3 className="mb-3 font-semibold text-zinc-900">Thanh toán</h3>
          <div className="space-y-2">
            <p>Phương thức: <strong>{order.paymentMethod}</strong></p>
            <p>
              Trạng thái:{' '}
              <strong>{PAYMENT_STATUS_LABELS[order.paymentStatus] ?? order.paymentStatus}</strong>
            </p>
            {order.cancelReason && (
              <p className="text-red-700">Lý do hủy: {order.cancelReason}</p>
            )}
          </div>
        </div>
      </div>

      <div className="min-w-0 space-y-3">
        <h3 className="font-semibold text-zinc-900">Sản phẩm đã đặt</h3>
        <div className="min-w-0 overflow-x-auto rounded-2xl border border-zinc-200/80 bg-white">
          <table className="w-full border-collapse text-left">
            <thead className="border-b border-zinc-200 bg-zinc-50/70 text-xs uppercase text-zinc-600">
              <tr>
                <th className="min-w-[10rem] py-2.5 pl-4 pr-2.5">Sản phẩm</th>
                <th className="whitespace-nowrap p-2.5 text-right">Đơn giá</th>
                <th className="whitespace-nowrap p-2.5 text-right">SL</th>
                <th className="whitespace-nowrap p-2.5 text-right last:pr-4">Thành tiền</th>
                {showReviewLinks && order.status === 'COMPLETED' && (
                  <th className="whitespace-nowrap py-2.5 pl-2.5 pr-4 text-right">Đánh giá</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {order.items.map((item) => (
                <tr key={item.id}>
                  <td className="min-w-[10rem] py-2.5 pl-4 pr-2.5">
                    <div className="font-medium text-zinc-900">{item.productName}</div>
                    <div className="text-xs text-zinc-600">{item.variantName}</div>
                    <div className="break-all text-xs text-zinc-500">{item.sku}</div>
                  </td>
                  <td className="whitespace-nowrap p-2.5 text-right tabular-nums text-zinc-800">
                    <div>{money.format(item.unitPrice)} ₫</div>
                    {item.listPrice > item.unitPrice && (
                      <div className="text-xs text-zinc-400 line-through">{money.format(item.listPrice)} ₫</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap p-2.5 text-right tabular-nums text-zinc-800">{item.quantity}</td>
                  <td className="whitespace-nowrap p-2.5 text-right tabular-nums text-zinc-800 last:pr-4">{money.format(item.lineSubtotal)} ₫</td>
                  {showReviewLinks && order.status === 'COMPLETED' && (
                    <td className="whitespace-nowrap py-2.5 pl-2.5 pr-4 text-right">
                      <Link className="text-blue-700 underline" to={`/products/${item.productId}`}>
                        Viết đánh giá
                      </Link>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <dl className="ml-auto max-w-xs space-y-2.5 rounded-2xl border border-zinc-200/80 bg-white p-4">
        <div className="flex justify-between gap-4">
          <dt className="text-zinc-600">Tạm tính</dt>
          <dd className="whitespace-nowrap tabular-nums text-zinc-900">{money.format(order.subtotal)} ₫</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-zinc-600">Giảm voucher</dt>
          <dd className="whitespace-nowrap tabular-nums text-zinc-900">
            {order.voucherDiscount > 0 ? `-${money.format(order.voucherDiscount)} ₫` : '0 ₫'}
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-zinc-600">Phí vận chuyển</dt>
          <dd className="whitespace-nowrap tabular-nums text-zinc-900">{money.format(order.shippingFee)} ₫</dd>
        </div>
        <div className="flex justify-between gap-4 border-t border-zinc-200 pt-3 font-bold text-zinc-950">
          <dt>Tổng thanh toán</dt>
          <dd className="whitespace-nowrap tabular-nums">{money.format(order.finalTotal)} ₫</dd>
        </div>
      </dl>

      <div className="space-y-3">
        <h3 className="font-semibold text-zinc-900">Lịch sử trạng thái</h3>
        <ol className="space-y-4 border-l-2 border-zinc-200 pl-4">
          {order.statusHistory.map((entry, idx) => (
            <li key={`${entry.toStatus}-${entry.changedAt}-${idx}`} className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-zinc-900">
                  {entry.fromStatus ? `${ORDER_STATUS_LABELS[entry.fromStatus]} → ` : ''}
                  {ORDER_STATUS_LABELS[entry.toStatus]}
                </span>
                <span className="text-xs text-zinc-500">{formatDateTime(entry.changedAt)}</span>
              </div>
              <div className="text-xs text-zinc-600">
                Người thực hiện: {entry.changedBy}
                {entry.note ? ` · ${entry.note}` : ''}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
