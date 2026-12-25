import axios from 'axios';
import api from './axios';
import { getApiErrorMessage } from './apiFeedback';

export interface CheckoutAddress {
  id: number;
  recipientName: string;
  recipientPhone: string;
  province: string;
  district: string;
  ward: string;
  streetAddress: string;
  isDefault: boolean;
}

export interface CheckoutLine {
  productId: number;
  variantId: number;
  productName: string;
  variantName: string;
  sku: string;
  listPrice: number;
  unitPrice: number;
  quantity: number;
  lineSubtotal: number;
}

export interface CheckoutContext {
  addresses: CheckoutAddress[];
  items: CheckoutLine[];
  subtotal: number;
  shippingFee: number;
  finalTotal: number;
}

export interface CheckoutRequest {
  addressId?: number;
  newAddress?: Omit<CheckoutAddress, 'id' | 'isDefault'>;
  paymentMethod: 'COD' | 'SANDBOX';
  voucherCode?: string;
  note?: string;
}

export interface CheckoutOrder {
  id: number;
  orderCode: string;
  status: string;
  paymentMethod?: string;
  paymentStatus: string;
  finalTotal: number;
}

export interface PaymentAttempt {
  paymentId: number;
  transactionRef: string;
  provider: 'VNPAY_SANDBOX' | 'MOCK_GATEWAY' | 'COD';
  status: string;
  redirectUrl: string | null;
}

export interface CheckoutResponse {
  order: CheckoutOrder;
  paymentAttempt: PaymentAttempt | null;
}

export interface CheckoutPreview {
  subtotal: number;
  voucherDiscount: number;
  shippingFee: number;
  finalTotal: number;
}

async function authorization(getToken: () => Promise<string | null>) {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập để tiếp tục thanh toán.');
  return { Authorization: `Bearer ${token}` };
}

export async function fetchCheckoutContext(
  getToken: () => Promise<string | null>,
  signal?: AbortSignal,
) {
  const response = await api.get<{ data: CheckoutContext }>('/checkout/context', {
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

export async function previewCheckout(
  getToken: () => Promise<string | null>,
  voucherCode: string,
) {
  const response = await api.post<{ data: CheckoutPreview }>('/checkout/preview',
    { voucherCode: voucherCode.trim() || null },
    { headers: await authorization(getToken), notifyOnError: false });
  return response.data.data;
}

export async function createCheckoutOrder(
  getToken: () => Promise<string | null>,
  request: CheckoutRequest,
  idempotencyKey: string,
) {
  const response = await api.post<{ data: CheckoutResponse }>('/checkout/orders', request,
    { headers: { ...await authorization(getToken), 'Idempotency-Key': idempotencyKey }, notifyOnError: false });
  return response.data.data;
}

export async function completeMockPayment(
  getToken: () => Promise<string | null>,
  paymentId: number,
  result: 'SUCCESS' | 'FAILED',
) {
  await api.post(`/payments/${paymentId}/mock-result`, { result },
    { headers: await authorization(getToken), notifyOnError: false });
}

export async function createPaymentAttempt(
  getToken: () => Promise<string | null>,
  orderId: number,
  provider: 'VNPAY_SANDBOX' | 'MOCK_GATEWAY' | 'COD',
) {
  const response = await api.post<{ data: PaymentAttempt }>(`/orders/${orderId}/payments`,
    { provider },
    { headers: await authorization(getToken), notifyOnError: false });
  return response.data.data;
}

export async function createCodPaymentAttempt(
  getToken: () => Promise<string | null>,
  orderId: number,
) {
  return createPaymentAttempt(getToken, orderId, 'COD');
}

export async function createSandboxPaymentAttempt(
  getToken: () => Promise<string | null>,
  orderId: number,
) {
  return createPaymentAttempt(getToken, orderId, 'VNPAY_SANDBOX');
}

export async function fetchCustomerOrder(
  getToken: () => Promise<string | null>,
  orderId: number,
  signal?: AbortSignal,
) {
  const response = await api.get<{ data: CheckoutOrder }>(`/orders/${orderId}`, {
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

export function paymentGatewayMessage(code: string | null) {
  if (!code) return null;
  if (code === '00') return 'Cổng thanh toán ghi nhận giao dịch thành công (Mã 00).';
  if (code === '24') return 'Bạn đã hủy giao dịch thanh toán trên cổng VNPay (Mã 24).';
  if (code === '11') return 'Giao dịch đã hết hạn chờ thanh toán (Mã 11).';
  if (code === '51') return 'Tài khoản không đủ số dư để thực hiện giao dịch (Mã 51).';
  return `Giao dịch thanh toán không thành công (Mã ${code}).`;
}

export function checkoutError(error: unknown) {
  if (axios.isAxiosError(error)) {
    const code = error.response?.data?.error?.code;
    const message = error.response?.data?.error?.message;
    if (typeof message === 'string') return message;
    if (code === 'CHECKOUT_CART_EMPTY') return 'Giỏ hàng đang trống.';
    if (code === 'CHECKOUT_OUT_OF_STOCK') return 'Sản phẩm vừa hết hàng. Hãy cập nhật giỏ hàng rồi thử lại.';
    if (code === 'CHECKOUT_VOUCHER_INVALID') return 'Voucher không còn hợp lệ. Hãy kiểm tra mã và điều kiện áp dụng.';
  }
  return getApiErrorMessage(error);
}
