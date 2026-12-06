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
  code: string;
  subtotal: number;
  categoryIds?: number[];
}

export interface ApplyVoucherResponse {
  voucherId: number;
  code: string;
  name: string;
  discountType: DiscountType;
  discountAmount: number;
  finalTotal: number;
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
  const response = await api.post<{ data: ApplyVoucherResponse }>('/vouchers/apply', request, {
    headers: await authorization(getToken),
    notifyOnError: false,
  });
  return response.data.data;
}

const messages: Record<string, string> = {
  VOUCHER_NOT_FOUND: 'Mã giảm giá không tồn tại.',
  VOUCHER_DUPLICATE_CODE: 'Mã voucher đã tồn tại, vui lòng chọn mã khác.',
  VOUCHER_INACTIVE: 'Mã giảm giá hiện đang tạm ngưng hoạt động.',
  VOUCHER_NOT_STARTED: 'Mã giảm giá chưa đến thời gian áp dụng.',
  VOUCHER_EXPIRED: 'Mã giảm giá đã hết hạn sử dụng.',
  VOUCHER_USAGE_LIMIT_REACHED: 'Mã giảm giá đã hết lượt sử dụng.',
  VOUCHER_USER_LIMIT_REACHED: 'Bạn đã dùng hết số lượt cho phép của mã này.',
  VOUCHER_MIN_ORDER_NOT_MET: 'Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã.',
  VOUCHER_CATEGORY_NOT_APPLICABLE: 'Mã giảm giá không áp dụng cho danh mục sản phẩm trong giỏ hàng.',
  CATALOG_NOT_FOUND: 'Danh mục áp dụng không tồn tại.',
  VALIDATION_ERROR: 'Thông tin voucher không hợp lệ. Vui lòng kiểm tra lại.',
};

export function voucherError(error: unknown) {
  if (axios.isAxiosError(error)) {
    const code = error.response?.data?.error?.code;
    const serverMessage = error.response?.data?.error?.message;
    if (typeof code === 'string' && messages[code]) {
      return code === 'VALIDATION_ERROR' && typeof serverMessage === 'string' && serverMessage.trim()
        ? serverMessage
        : messages[code];
    }
  }
  return getApiErrorMessage(error);
}

export function formatVnd(amount: number) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
}
