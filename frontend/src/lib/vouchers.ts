import axios from 'axios';
import api from './axios';
import { getApiErrorMessage } from './apiFeedback';

export type DiscountType = 'PERCENT' | 'FIXED';

export interface VoucherAdminView {
  id: number;
  code: string;
  name: string;
  discountType: DiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderValue: number;
  usageLimit: number;
  usedCount: number;
  perUserLimit: number;
  applicableCategoryId: number | null;
  applicableCategoryName: string | null;
  startAt: string;
  endAt: string;
  active: boolean;
  createdAt: string;
}

export interface VoucherPage {
  items: VoucherAdminView[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface VoucherFilters {
  query: string;
  active: '' | 'true' | 'false';
  discountType?: '' | DiscountType;
  page: number;
}

export interface VoucherInput {
  code: string;
  name: string;
  discountType: DiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderValue: number;
  usageLimit: number;
  perUserLimit: number;
  applicableCategoryId: number | null;
  startAt: string;
  endAt: string;
  active: boolean;
}

export interface ApplyVoucherRequest {
  voucherCode: string;
}

export interface ApplyVoucherResponse {
  voucher: Pick<VoucherAdminView, 'id' | 'code' | 'name' | 'discountType' | 'discountValue' | 'maxDiscountAmount'>;
  subtotalAmount: number;
  voucherDiscount: number;
  shippingFee: number;
  finalTotal: number;
}

export interface PublicVoucherView {
  code: string;
  name: string;
  discountType: DiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderValue: number;
  applicableCategoryId: number | null;
  applicableCategoryName: string | null;
  startAt: string;
  endAt: string;
}

export async function fetchActiveVouchers(signal?: AbortSignal): Promise<PublicVoucherView[]> {
  const response = await api.get<{ data: PublicVoucherView[] }>('/vouchers/active', {
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

async function authorization(getToken: () => Promise<string | null>) {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập lại.');
  return { Authorization: `Bearer ${token}` };
}

export async function listVouchers(
  getToken: () => Promise<string | null>,
  filters: VoucherFilters,
  signal?: AbortSignal,
) {
  const response = await api.get<{ data: VoucherPage }>('/admin/vouchers', {
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
    params: {
      query: filters.query,
      active: filters.active === '' ? undefined : filters.active === 'true',
      discountType: filters.discountType || undefined,
      page: filters.page,
      size: 20,
    },
  });
  return response.data.data;
}

export async function createVoucher(getToken: () => Promise<string | null>, input: VoucherInput) {
  const response = await api.post<{ data: VoucherAdminView }>('/admin/vouchers', input, {
    headers: await authorization(getToken),
    notifyOnError: false,
  });
  return response.data.data;
}

export async function updateVoucher(getToken: () => Promise<string | null>, id: number, input: VoucherInput) {
  const response = await api.put<{ data: VoucherAdminView }>(`/admin/vouchers/${id}`, input, {
    headers: await authorization(getToken),
    notifyOnError: false,
  });
  return response.data.data;
}

export async function toggleVoucherStatus(
  getToken: () => Promise<string | null>,
  id: number,
  active: boolean,
) {
  const response = await api.patch<{ data: VoucherAdminView }>(
    `/admin/vouchers/${id}/status`,
    { active },
    { headers: await authorization(getToken), notifyOnError: false },
  );
  return response.data.data;
}

export async function applyVoucher(
  getToken: () => Promise<string | null>,
  request: ApplyVoucherRequest,
) {
  const response = await api.post<{ data: ApplyVoucherResponse }>('/cart/apply-voucher', request, {
    headers: await authorization(getToken),
    notifyOnError: false,
  });
  return response.data.data;
}

const messages: Record<string, string> = {
  CART_EMPTY: 'Giỏ hàng của bạn đang trống.',
  CART_ITEM_INACTIVE: 'Giỏ hàng có sản phẩm đã ngừng kinh doanh. Vui lòng cập nhật giỏ hàng.',
  VOUCHER_NOT_FOUND: 'Mã giảm giá không tồn tại hoặc đã ngừng áp dụng.',
  VOUCHER_CODE_ALREADY_EXISTS: 'Mã voucher đã tồn tại, vui lòng chọn mã khác.',
  VOUCHER_EXPIRED: 'Mã giảm giá đã hết hạn sử dụng.',
  VOUCHER_USAGE_LIMIT_EXCEEDED: 'Mã giảm giá đã hết lượt sử dụng.',
  VOUCHER_MIN_ORDER_NOT_MET: 'Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã.',
  VOUCHER_CATEGORY_MISMATCH: 'Mã giảm giá không áp dụng cho danh mục sản phẩm trong giỏ hàng.',
  CATALOG_NOT_FOUND: 'Danh mục áp dụng không tồn tại.',
  VALIDATION_ERROR: 'Thông tin voucher không hợp lệ. Vui lòng kiểm tra lại.',
};

export function voucherError(error: unknown) {
  if (axios.isAxiosError(error)) {
    const code = error.response?.data?.error?.code;
    const serverMessage = error.response?.data?.error?.message;
    const minimum = error.response?.data?.error?.metadata?.minOrderValue;
    if (code === 'VOUCHER_MIN_ORDER_NOT_MET' && typeof minimum === 'number' && Number.isFinite(minimum)) {
      return `Đơn hàng cần đạt ít nhất ${formatVnd(minimum)} để áp dụng mã.`;
    }
    if (typeof code === 'string' && Object.hasOwn(messages, code)) {
      const useServerMessage = code === 'VALIDATION_ERROR' || code === 'VOUCHER_EXPIRED' || code === 'VOUCHER_USAGE_LIMIT_EXCEEDED';
      return useServerMessage && typeof serverMessage === 'string' && serverMessage.trim()
        ? serverMessage
        : messages[code];
    }
  }
  return getApiErrorMessage(error);
}

export function formatVnd(amount: number) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
}
