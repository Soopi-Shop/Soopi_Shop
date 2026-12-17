import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { PaymentActionPanel } from '../components/PaymentActionPanel';
import { useAuthContext } from '../hooks/useAuthContext';
import { checkoutError, fetchCustomerOrder, paymentGatewayMessage } from '../lib/checkout';

const buttonClass = 'rounded border border-gray-300 bg-white px-4 py-2 text-gray-900 disabled:cursor-not-allowed disabled:opacity-50';
const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

const paymentStatusLabels: Record<string, string> = {
  PAID: 'Đã thanh toán',
  FAILED: 'Thanh toán thất bại',
  UNPAID: 'Chờ thanh toán',
  REFUNDED: 'Đã hoàn tiền',
};

export function PaymentResult() {
  const [searchParams] = useSearchParams();
  const { getToken, isLoaded, isSignedIn, role, currentUserId, profileError } = useAuthContext();

  const rawOrderId = searchParams.get('orderId');
  const parsedOrderId = rawOrderId ? Number(rawOrderId) : NaN;
  const validOrderId = Number.isInteger(parsedOrderId) && parsedOrderId > 0 ? parsedOrderId : null;
  const queryPaymentStatus = searchParams.get('paymentStatus');
  const gatewayCode = searchParams.get('gatewayResponseCode');

  const isNonCustomerSignedIn = isLoaded && isSignedIn && role != null && role !== 'CUSTOMER';
  const canLoadOrder = validOrderId !== null && isLoaded && isSignedIn && !profileError
    && (role === undefined || role === 'CUSTOMER');

  const orderQuery = useQuery({
    queryKey: ['customer-order', currentUserId, validOrderId],
    queryFn: ({ signal }) => fetchCustomerOrder(getToken, validOrderId!, signal),
    enabled: canLoadOrder,
    retry: false,
  });

  if (validOrderId === null) {
    return (
      <section className="mx-auto max-w-3xl space-y-4 rounded-lg bg-white p-6 text-gray-900">
        <h1 className="text-2xl font-bold">Kết quả thanh toán</h1>
        <p role="alert" className="text-red-700">Thiếu hoặc sai mã đơn hàng trong đường dẫn trả về.</p>
        <Link className="underline" to="/products">Tiếp tục mua sắm</Link>
      </section>
    );
  }

  const order = orderQuery.data;
  const effectivePaymentStatus = order?.paymentStatus ?? queryPaymentStatus ?? 'UNPAID';
  const gatewayNote = paymentGatewayMessage(gatewayCode);
  const isCodOrder = order?.paymentMethod === 'COD';
  const canRecover = canLoadOrder && !orderQuery.isPending && !orderQuery.isError
    && order?.status === 'PENDING' && !isCodOrder && effectivePaymentStatus !== 'PAID';

  return (
    <section className="mx-auto max-w-3xl space-y-5 rounded-lg bg-white p-6 text-gray-900">
      <h1 className="text-2xl font-bold">Kết quả thanh toán</h1>

      {!isLoaded && <p role="status">Đang kiểm tra phiên đăng nhập...</p>}
      {isLoaded && !isSignedIn && (
        <p role="status">Vui lòng đăng nhập để xem chi tiết đơn hàng hoặc thực hiện thanh toán lại.</p>
      )}
      {isNonCustomerSignedIn && (
        <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">
          Chỉ tài khoản khách hàng (Customer) sở hữu đơn hàng mới có thể xem và thanh toán lại đơn này.
        </p>
      )}
      {profileError && <p role="alert" className="text-red-700">{profileError}</p>}
      {canLoadOrder && orderQuery.isPending && (
        <p role="status">Đang kiểm tra trạng thái đơn hàng...</p>
      )}
      {orderQuery.isError && (
        <div role="alert" className="space-y-2 rounded border border-red-300 bg-red-50 p-3 text-red-800">
          <p>{checkoutError(orderQuery.error)}</p>
          <button type="button" className={buttonClass} onClick={() => { void orderQuery.refetch(); }}>
            Thử tải lại
          </button>
        </div>
      )}

      <div className="space-y-2 rounded border p-4">
        <p>
          Đơn hàng: <strong>{order ? order.orderCode : `#${validOrderId}`}</strong>
        </p>
        {order && (
          <>
            <p>Trạng thái đơn hàng: <strong>{order.status}</strong></p>
            {order.paymentMethod && <p>Phương thức thanh toán: <strong>{order.paymentMethod}</strong></p>}
            <p>Tổng thanh toán: <strong>{money.format(order.finalTotal)} ₫</strong></p>
          </>
        )}
        <p>
          Trạng thái thanh toán:{' '}
          <strong>{paymentStatusLabels[effectivePaymentStatus] ?? effectivePaymentStatus}</strong>{' '}
          <span className="text-sm text-gray-600">({effectivePaymentStatus})</span>
        </p>
        {gatewayNote && <p className="text-sm text-gray-700">{gatewayNote}</p>}
      </div>

      {effectivePaymentStatus === 'PAID' && (
        <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-green-800">
          Thanh toán thành công. Cảm ơn bạn đã đặt hàng tại Soopi Shop!
        </p>
      )}

      {isCodOrder && effectivePaymentStatus !== 'PAID' && (
        <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-green-800">
          Đơn hàng COD đã được ghi nhận. Nhân viên sẽ xác nhận đơn hàng.
        </p>
      )}

      {effectivePaymentStatus === 'UNPAID' && !isCodOrder && canLoadOrder && !orderQuery.isPending && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-gray-700">
            Nếu bạn vừa hoàn tất thanh toán trên Sandbox, hệ thống có thể mất vài giây để đồng bộ IPN.
          </span>
          <button type="button" className={buttonClass} onClick={() => { void orderQuery.refetch(); }}>
            Kiểm tra lại trạng thái
          </button>
        </div>
      )}

      {canRecover && (
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">Bạn có thể thử lại hoặc đổi phương thức thanh toán</h2>
          <PaymentActionPanel
            key={validOrderId}
            orderId={validOrderId}
            initialAttempt={null}
            onOrderUpdated={() => { void orderQuery.refetch(); }}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-4">
        <Link className="underline" to="/products">Tiếp tục mua sắm</Link>
        <Link className="underline" to="/cart">Về giỏ hàng</Link>
      </div>
    </section>
  );
}
