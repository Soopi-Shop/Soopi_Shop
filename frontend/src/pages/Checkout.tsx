import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';
import { cartQueryKey } from '../hooks/useCart';
import {
  checkoutError, completeMockPayment, createCheckoutOrder, createCodPaymentAttempt,
  fetchCheckoutContext, previewCheckout,
} from '../lib/checkout';
import type { CheckoutAddress, CheckoutPreview, CheckoutRequest, PaymentAttempt } from '../lib/checkout';

const fieldClass = 'w-full rounded border border-gray-300 bg-white px-3 py-2 text-gray-900';
const buttonClass = 'rounded border border-gray-300 bg-white px-4 py-2 text-gray-900 disabled:cursor-not-allowed disabled:opacity-50';
const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

type InlineAddress = Omit<CheckoutAddress, 'id' | 'isDefault'>;

const emptyAddress: InlineAddress = {
  recipientName: '',
  recipientPhone: '',
  province: '',
  district: '',
  ward: '',
  streetAddress: '',
};

function newIdempotencyKey() {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function Checkout() {
  const { getToken, isLoaded, isSignedIn, role, currentUserId, profileError } = useAuthContext();
  const queryClient = useQueryClient();
  const [addressId, setAddressId] = useState<number | null>(null);
  const [useNewAddress, setUseNewAddress] = useState(false);
  const [newAddress, setNewAddress] = useState<InlineAddress>(emptyAddress);
  const [voucherCode, setVoucherCode] = useState('');
  const [note, setNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'SANDBOX'>('COD');
  const [pricePreview, setPricePreview] = useState<CheckoutPreview | null>(null);
  const [mockResult, setMockResult] = useState<'SUCCESS' | 'FAILED' | null>(null);
  const [codFallback, setCodFallback] = useState<PaymentAttempt | null>(null);
  const lastAttemptRef = useRef<{ signature: string; key: string } | null>(null);

  const isNonCustomerSignedIn = isLoaded && isSignedIn && role != null && role !== 'CUSTOMER';
  const canLoadContext = isLoaded && isSignedIn && !profileError && (role === undefined || role === 'CUSTOMER');

  const context = useQuery({
    queryKey: ['checkout-context', currentUserId],
    queryFn: ({ signal }) => fetchCheckoutContext(getToken, signal),
    enabled: canLoadContext,
    retry: false,
  });

  const preview = useMutation({
    mutationFn: (code: string) => previewCheckout(getToken, code),
    onSuccess: setPricePreview,
  });

  const order = useMutation({
    mutationFn: ({ request, key }: { request: CheckoutRequest; key: string }) =>
      createCheckoutOrder(getToken, request, key),
    onSuccess: result => {
      void queryClient.invalidateQueries({ queryKey: cartQueryKey(currentUserId ?? undefined) });
      if (result.paymentAttempt?.redirectUrl) {
        window.location.assign(result.paymentAttempt.redirectUrl);
      }
    },
  });

  const mockPayment = useMutation({
    mutationFn: ({ paymentId, result }: { paymentId: number; result: 'SUCCESS' | 'FAILED' }) =>
      completeMockPayment(getToken, paymentId, result),
    onSuccess: (_, variables) => setMockResult(variables.result),
  });

  const codPayment = useMutation({
    mutationFn: (orderId: number) => createCodPaymentAttempt(getToken, orderId),
    onSuccess: setCodFallback,
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (order.isPending) return;
    const request: CheckoutRequest = {
      paymentMethod,
      voucherCode: voucherCode.trim() || undefined,
      note: note.trim() || undefined,
      ...(addressFormVisible ? { newAddress } : selectedAddressId !== null ? { addressId: selectedAddressId } : {}),
    };
    const signature = JSON.stringify(request);
    const key = lastAttemptRef.current?.signature === signature
      ? lastAttemptRef.current.key
      : newIdempotencyKey();
    lastAttemptRef.current = { signature, key };
    order.mutate({ request, key });
  };

  if (!isLoaded) return <p role="status">Đang kiểm tra phiên đăng nhập...</p>;
  if (!isSignedIn) {
    return <p role="status">Vui lòng đăng nhập bằng nút trên thanh điều hướng trước khi thanh toán.</p>;
  }
  if (isNonCustomerSignedIn) {
    return <section className="mx-auto max-w-3xl space-y-4 rounded-lg bg-white p-6 text-gray-900">
      <h1 className="text-2xl font-bold">Thanh toán</h1>
      <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-4 text-amber-900">
        Chỉ tài khoản khách hàng (Customer) mới có thể thực hiện thanh toán.
      </p>
      <Link className="underline" to="/products">Về trang sản phẩm</Link>
    </section>;
  }
  if (profileError) return <p role="alert">{profileError}</p>;
  if (context.isPending) return <p role="status">Đang tải giỏ hàng và địa chỉ giao hàng...</p>;
  if (context.isError) {
    return <div role="alert" className="space-y-3">
      <p>{checkoutError(context.error)}</p>
      <button type="button" className={buttonClass} onClick={() => { void context.refetch(); }}>Thử lại</button>
    </div>;
  }
  const orderResult = order.data;
  if (!orderResult && context.data.items.length === 0) {
    return <section className="mx-auto max-w-3xl space-y-4 rounded-lg bg-white p-6 text-gray-900">
      <h1 className="text-2xl font-bold">Thanh toán</h1>
      <p>Giỏ hàng đang trống.</p>
      <Link className="underline" to="/products">Tiếp tục mua sắm</Link>
    </section>;
  }

  const paymentAttempt = orderResult?.paymentAttempt;
  const activePaymentAttempt = codFallback ?? paymentAttempt;
  const subtotal = pricePreview?.subtotal ?? context.data.subtotal;
  const discount = pricePreview?.voucherDiscount ?? 0;
  const finalTotal = pricePreview?.finalTotal ?? subtotal;
  const defaultAddressId = context.data.addresses.find(address => address.isDefault)?.id ?? null;
  const selectedAddressId = addressId ?? defaultAddressId;
  const addressFormVisible = useNewAddress || context.data.addresses.length === 0;

  if (orderResult) {
    return <section className="mx-auto max-w-3xl space-y-5 rounded-lg bg-white p-6 text-gray-900">
      <h1 className="text-2xl font-bold">Đã tạo đơn hàng {orderResult.order.orderCode}</h1>
      <p>Trạng thái đơn hàng: <strong>{orderResult.order.status}</strong></p>
      {activePaymentAttempt?.provider === 'MOCK_GATEWAY' && (
        <div className="space-y-3 rounded border border-amber-300 bg-amber-50 p-4">
          <p>Sandbox hiện không khả dụng. Bạn có thể mô phỏng kết quả thanh toán để tiếp tục.</p>
          {mockResult && <p role="status">Kết quả mô phỏng: {mockResult === 'SUCCESS' ? 'thành công' : 'thất bại'}.</p>}
          {mockResult === null && <div className="flex flex-wrap gap-3">
            <button type="button" className={buttonClass} disabled={mockPayment.isPending}
              onClick={() => mockPayment.mutate({ paymentId: activePaymentAttempt.paymentId, result: 'SUCCESS' })}>
              Mô phỏng thanh toán thành công
            </button>
            <button type="button" className={buttonClass} disabled={mockPayment.isPending}
              onClick={() => mockPayment.mutate({ paymentId: activePaymentAttempt.paymentId, result: 'FAILED' })}>
              Mô phỏng thanh toán thất bại
            </button>
          </div>}
          {mockResult === 'FAILED' && <button type="button" className={buttonClass}
            disabled={codPayment.isPending}
            onClick={() => codPayment.mutate(orderResult.order.id)}>
            Chuyển sang thanh toán khi nhận hàng (COD)
          </button>}
          {mockPayment.isError && <p role="alert">{checkoutError(mockPayment.error)}</p>}
          {codPayment.isError && <p role="alert">{checkoutError(codPayment.error)}</p>}
        </div>
      )}
      {activePaymentAttempt?.provider === 'VNPAY_SANDBOX' && (
        <p>Đang chuyển đến cổng thanh toán Sandbox...</p>
      )}
      {activePaymentAttempt?.provider === 'COD' && (
        <p>Đơn hàng COD đã được ghi nhận. Nhân viên sẽ xác nhận đơn hàng.</p>
      )}
      {!activePaymentAttempt && <p>Đơn hàng đã được tạo.</p>}
      <Link className="underline" to="/products">Tiếp tục mua sắm</Link>
    </section>;
  }

  return <section className="mx-auto max-w-5xl space-y-5 rounded-lg bg-white p-4 text-gray-900 sm:p-6">
    <h1 className="text-2xl font-bold">Thanh toán</h1>
    <form className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]" onSubmit={submit}>
      <div className="space-y-6">
        <fieldset className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <legend className="text-lg font-semibold">Địa chỉ giao hàng</legend>
            <Link to="/profile" className="text-sm text-blue-700 underline">Quản lý sổ địa chỉ</Link>
          </div>
          {context.data.addresses.map(address => (
            <label key={address.id} className="flex cursor-pointer gap-3 rounded border p-3">
              <input type="radio" name="address" checked={!addressFormVisible && selectedAddressId === address.id}
                onChange={() => { setAddressId(address.id); setUseNewAddress(false); }} />
              <span>
                <strong>{address.recipientName}</strong> · {address.recipientPhone}
                <br />{address.streetAddress}, {address.ward}, {address.district}, {address.province}
                {address.isDefault && <span className="ml-2 text-sm text-gray-600">(Mặc định)</span>}
              </span>
            </label>
          ))}
          <label className="flex cursor-pointer gap-3 rounded border p-3">
            <input type="radio" name="address" checked={addressFormVisible}
              onChange={() => setUseNewAddress(true)} />
            <span>Nhập địa chỉ giao hàng khác</span>
          </label>
          {addressFormVisible && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">Người nhận
                <input className={fieldClass} required maxLength={150} value={newAddress.recipientName}
                  onChange={event => setNewAddress({ ...newAddress, recipientName: event.target.value })} />
              </label>
              <label className="space-y-1">Số điện thoại
                <input className={fieldClass} required maxLength={20} value={newAddress.recipientPhone}
                  onChange={event => setNewAddress({ ...newAddress, recipientPhone: event.target.value })} />
              </label>
              <label className="space-y-1">Tỉnh / Thành phố
                <input className={fieldClass} required maxLength={100} value={newAddress.province}
                  onChange={event => setNewAddress({ ...newAddress, province: event.target.value })} />
              </label>
              <label className="space-y-1">Quận / Huyện
                <input className={fieldClass} required maxLength={100} value={newAddress.district}
                  onChange={event => setNewAddress({ ...newAddress, district: event.target.value })} />
              </label>
              <label className="space-y-1">Phường / Xã
                <input className={fieldClass} required maxLength={100} value={newAddress.ward}
                  onChange={event => setNewAddress({ ...newAddress, ward: event.target.value })} />
              </label>
              <label className="space-y-1 sm:col-span-2">Địa chỉ cụ thể
                <input className={fieldClass} required maxLength={255} value={newAddress.streetAddress}
                  onChange={event => setNewAddress({ ...newAddress, streetAddress: event.target.value })} />
              </label>
            </div>
          )}
        </fieldset>

        <label className="block space-y-2">
          <span className="text-lg font-semibold">Ghi chú giao hàng</span>
          <textarea className={fieldClass} rows={3} maxLength={500} value={note}
            onChange={event => setNote(event.target.value)} />
        </label>

        <fieldset className="space-y-3">
          <legend className="text-lg font-semibold">Phương thức thanh toán</legend>
          <label className="flex items-center gap-3">
            <input type="radio" name="payment" value="COD" checked={paymentMethod === 'COD'}
              onChange={() => setPaymentMethod('COD')} />
            Thanh toán khi nhận hàng (COD)
          </label>
          <label className="flex items-center gap-3">
            <input type="radio" name="payment" value="SANDBOX" checked={paymentMethod === 'SANDBOX'}
              onChange={() => setPaymentMethod('SANDBOX')} />
            Thanh toán trực tuyến (Payment Sandbox)
          </label>
        </fieldset>
      </div>

      <aside className="h-fit space-y-4 rounded border p-4">
        <h2 className="text-lg font-semibold">Đơn hàng của bạn</h2>
        <ul className="divide-y">
          {context.data.items.map(item => (
            <li key={item.variantId} className="space-y-1 py-3">
              <p className="font-medium">{item.productName} · {item.variantName}</p>
              <p className="text-sm text-gray-600">{item.sku} × {item.quantity}</p>
              <p>{money.format(item.lineSubtotal)} ₫</p>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="voucher-code">Mã voucher</label>
          <input id="voucher-code" className={fieldClass} maxLength={50} placeholder="Mã voucher"
            value={voucherCode} onChange={event => { setVoucherCode(event.target.value); setPricePreview(null); }} />
          <button type="button" className={buttonClass} disabled={preview.isPending}
            onClick={() => preview.mutate(voucherCode)}>
            Áp dụng
          </button>
        </div>
        {preview.isError && <p role="alert" className="text-sm text-red-700">{checkoutError(preview.error)}</p>}
        {preview.isSuccess && <p role="status" className="text-sm text-green-700">Đã cập nhật voucher.</p>}
        <dl className="space-y-2 border-t pt-3">
          <div className="flex justify-between"><dt>Tạm tính</dt><dd>{money.format(subtotal)} ₫</dd></div>
          <div className="flex justify-between"><dt>Giảm voucher</dt><dd>-{money.format(discount)} ₫</dd></div>
          <div className="flex justify-between font-bold"><dt>Tổng thanh toán</dt><dd>{money.format(finalTotal)} ₫</dd></div>
        </dl>
        {(order.isError || mockPayment.isError) && (
          <p role="alert" className="text-sm text-red-700">
            {checkoutError(order.error ?? mockPayment.error)}
          </p>
        )}
        <button type="submit" className={`${buttonClass} w-full bg-blue-700! text-white!`}
          disabled={order.isPending || (!addressFormVisible && selectedAddressId === null)}>
          {order.isPending ? 'Đang tạo đơn...' : 'Đặt mua'}
        </button>
      </aside>
    </form>
  </section>;
}
