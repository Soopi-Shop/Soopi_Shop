import axios from 'axios';
import api from './axios';
import { getApiErrorMessage } from './apiFeedback';

export type OrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PROCESSING'
  | 'SHIPPING'
  | 'COMPLETED'
  | 'CANCELLED';

export const ALL_ORDER_STATUSES: OrderStatus[] = [
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPING',
  'COMPLETED',
  'CANCELLED',
];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: 'Chờ xác nhận',
  CONFIRMED: 'Đã xác nhận',
  PROCESSING: 'Đang xử lý',
  SHIPPING: 'Đang giao hàng',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
};

export const ORDER_STATUS_BADGE_CLASSES: Record<OrderStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-900',
  CONFIRMED: 'bg-blue-100 text-blue-900',
  PROCESSING: 'bg-indigo-100 text-indigo-900',
  SHIPPING: 'bg-purple-100 text-purple-900',
  COMPLETED: 'bg-green-100 text-green-900',
  CANCELLED: 'bg-red-100 text-red-900',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  UNPAID: 'Chưa thanh toán',
  PAID: 'Đã thanh toán',
  FAILED: 'Thất bại / Đã hủy',
  REFUNDED: 'Đã hoàn tiền',
};

export const NEXT_ORDER_TRANSITION: Record<OrderStatus, { status: OrderStatus; label: string } | null> = {
  PENDING: { status: 'CONFIRMED', label: 'Xác nhận đơn hàng' },
  CONFIRMED: { status: 'PROCESSING', label: 'Chuyển sang Đang xử lý' },
  PROCESSING: { status: 'SHIPPING', label: 'Chuyển sang Đang giao hàng' },
  SHIPPING: { status: 'COMPLETED', label: 'Hoàn tất đơn hàng' },
  COMPLETED: null,
  CANCELLED: null,
};

export interface OrderSummary {
  id: number;
  orderCode: string;
  status: OrderStatus;
  paymentMethod: string;
  paymentStatus: string;
  finalTotal: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOrderSummary extends OrderSummary {
  recipientName: string;
  recipientPhone: string;
}

export interface OrderItem {
  id: number;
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

export interface OrderStatusHistory {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  changedBy: string;
  note: string | null;
  changedAt: string;
}

export interface OrderDetail {
  id: number;
  orderCode: string;
  status: OrderStatus;
  paymentMethod: string;
  paymentStatus: string;
  recipientName: string;
  recipientPhone: string;
  shippingAddress: string;
  note: string | null;
  subtotal: number;
  voucherDiscount: number;
  shippingFee: number;
  finalTotal: number;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  statusHistory: OrderStatusHistory[];
}

export interface OrderPage {
  items: OrderSummary[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface AdminOrderPage {
  items: AdminOrderSummary[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

async function authorization(getToken: () => Promise<string | null>) {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập để tiếp tục.');
  return { Authorization: `Bearer ${token}` };
}

export async function fetchCustomerOrders(
  getToken: () => Promise<string | null>,
  params: { status?: OrderStatus | ''; page?: number; size?: number },
  signal?: AbortSignal,
) {
  const query: Record<string, string | number> = {
    page: params.page ?? 0,
    size: params.size ?? 10,
  };
  if (params.status) query.status = params.status;
  const response = await api.get<{ data: OrderPage }>('/orders', {
    params: query,
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

export async function fetchCustomerOrderDetail(
  getToken: () => Promise<string | null>,
  orderId: number,
  signal?: AbortSignal,
) {
  const response = await api.get<{ data: OrderDetail }>(`/orders/${orderId}`, {
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

export async function cancelCustomerOrder(
  getToken: () => Promise<string | null>,
  orderId: number,
  reason: string,
) {
  const response = await api.post<{ data: OrderDetail }>(
    `/orders/${orderId}/cancel`,
    { reason: reason.trim() },
    { headers: await authorization(getToken), notifyOnError: false },
  );
  return response.data.data;
}

export async function fetchAdminOrders(
  getToken: () => Promise<string | null>,
  params: { status?: OrderStatus | ''; query?: string; page?: number; size?: number },
  signal?: AbortSignal,
) {
  const query: Record<string, string | number> = {
    page: params.page ?? 0,
    size: params.size ?? 20,
  };
  if (params.status) query.status = params.status;
  if (params.query?.trim()) query.query = params.query.trim();
  const response = await api.get<{ data: AdminOrderPage }>('/admin/orders', {
    params: query,
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

export async function fetchAdminOrderDetail(
  getToken: () => Promise<string | null>,
  orderId: number,
  signal?: AbortSignal,
) {
  const response = await api.get<{ data: OrderDetail }>(`/admin/orders/${orderId}`, {
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

export async function transitionOrderStatus(
  getToken: () => Promise<string | null>,
  orderId: number,
  status: OrderStatus,
  note?: string,
) {
  const response = await api.put<{ data: OrderDetail }>(
    `/admin/orders/${orderId}/status`,
    { status, note: note?.trim() || undefined },
    { headers: await authorization(getToken), notifyOnError: false },
  );
  return response.data.data;
}

export function orderError(error: unknown) {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.error?.message;
    if (typeof message === 'string') return message;
  }
  return getApiErrorMessage(error);
}
