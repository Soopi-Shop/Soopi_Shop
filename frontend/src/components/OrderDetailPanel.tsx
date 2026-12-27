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
    <div className="space-y-5 text-sm text-gray-900">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-3">
        <div className="min-w-0">
          <h2 className="m-0! break-all text-xl! font-bold! text-gray-900!">Đơn hàng {order.orderCode}</h2>
          <p className="text-xs text-gray-600">Đặt lúc {formatDateTime(order.createdAt)}</p>
        </div>
        <span className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${ORDER_STATUS_BADGE_CLASSES[order.status]}`}>
          {ORDER_STATUS_LABELS[order.status]}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1 rounded border p-3">
          <h3 className="font-semibold text-gray-900">Thông tin giao hàng</h3>
          <p><strong>{order.recipientName}</strong> · {order.recipientPhone}</p>
          <p>{order.shippingAddress}</p>
          {order.note && <p className="text-gray-600">Ghi chú: {order.note}</p>}
        </div>
        <div className="space-y-1 rounded border p-3">
          <h3 className="font-semibold text-gray-900">Thanh toán</h3>
          <p>Phương thức: <strong>{order.paymentMethod}</strong></p>
          <p>
            Trạng thái:{' '}
            <strong>{PAYMENT_STATUS_LABELS[order.paymentStatus] ?? order.paymentStatus}</strong>{' '}
            <span className="text-xs text-gray-500">({order.paymentStatus})</span>
          </p>
          {order.cancelReason && (
            <p className="text-red-700">Lý do hủy: {order.cancelReason}</p>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="font-semibold text-gray-900">Sản phẩm đã đặt (Snapshot giá)</h3>
        <div className="overflow-x-auto rounded border">
          <table className="w-full border-collapse text-left">
            <thead className="bg-gray-50 text-xs uppercase text-gray-600">
              <tr>
                <th className="p-2.5">Sản phẩm / Biến thể</th>
                <th className="p-2.5">SKU</th>
                <th className="p-2.5 text-right">Đơn giá</th>
                <th className="p-2.5 text-right">SL</th>
                <th className="p-2.5 text-right">Thành tiền</th>
                {showReviewLinks && order.status === 'COMPLETED' && <th className="p-2.5 text-right">Đánh giá</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {order.items.map((item) => (
                <tr key={item.id}>
                  <td className="p-2.5">
                    <div className="font-medium">{item.productName}</div>
                    <div className="text-xs text-gray-600">{item.variantName}</div>
                  </td>
                  <td className="p-2.5 font-mono text-xs">{item.sku}</td>
                  <td className="p-2.5 text-right">
                    <div>{money.format(item.unitPrice)} ₫</div>
                    {item.listPrice > item.unitPrice && (
                      <div className="text-xs text-gray-400 line-through">{money.format(item.listPrice)} ₫</div>
                    )}
                  </td>
                  <td className="p-2.5 text-right">{item.quantity}</td>
                  <td className="p-2.5 text-right font-medium">{money.format(item.lineSubtotal)} ₫</td>
                  {showReviewLinks && order.status === 'COMPLETED' && (
                    <td className="p-2.5 text-right">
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

      <dl className="ml-auto max-w-xs space-y-1.5 rounded border bg-gray-50 p-3">
        <div className="flex justify-between"><dt>Tạm tính</dt><dd>{money.format(order.subtotal)} ₫</dd></div>
        <div className="flex justify-between"><dt>Giảm voucher</dt><dd>-{money.format(order.voucherDiscount)} ₫</dd></div>
        <div className="flex justify-between"><dt>Phí vận chuyển</dt><dd>{money.format(order.shippingFee)} ₫</dd></div>
        <div className="flex justify-between border-t pt-1.5 font-bold">
          <dt>Tổng thanh toán</dt>
          <dd>{money.format(order.finalTotal)} ₫</dd>
        </div>
      </dl>

      <div className="space-y-2">
        <h3 className="font-semibold text-gray-900">Lịch sử trạng thái</h3>
        <ol className="space-y-2 border-l-2 border-gray-200 pl-4">
          {order.statusHistory.map((entry, idx) => (
            <li key={`${entry.toStatus}-${entry.changedAt}-${idx}`} className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">
                  {entry.fromStatus ? `${ORDER_STATUS_LABELS[entry.fromStatus]} → ` : ''}
                  {ORDER_STATUS_LABELS[entry.toStatus]}
                </span>
                <span className="text-xs text-gray-500">{formatDateTime(entry.changedAt)}</span>
              </div>
              <div className="text-xs text-gray-600">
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
