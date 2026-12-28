import axios from 'axios';
import api from './axios';
import { getApiErrorMessage } from './apiFeedback';

export type OrderStatusKey = 'PENDING' | 'CONFIRMED' | 'PROCESSING' | 'SHIPPING' | 'COMPLETED' | 'CANCELLED';

export interface StatusCount {
  status: OrderStatusKey;
  count: number;
}

export interface DailyRevenuePoint {
  date: string;
  revenue: number;
  completedOrders: number;
}

export interface TopSellingItem {
  productId: number;
  variantId: number;
  productName: string;
  variantName: string;
  sku: string;
  totalQuantitySold: number;
  totalRevenue: number;
  currentStock: number;
}

export interface LowStockVariant {
  variantId: number;
  productId: number;
  productName: string;
  variantName: string;
  sku: string;
  stockQuantity: number;
  lowStockThreshold: number;
  salePrice: number;
}

export interface DashboardFilters {
  from: string;
  to: string;
  topLimit: number;
  lowStockLimit: number;
}

export interface DashboardSummary {
  totalRevenue: number;
  completedOrders: number;
  totalOrders: number;
  averageOrderValue: number;
  ordersByStatus: StatusCount[];
  revenueByDate: DailyRevenuePoint[];
  topSellingProducts: TopSellingItem[];
  lowStockTotalCount: number;
  lowStockVariants: LowStockVariant[];
  filter: {
    from: string | null;
    to: string | null;
    topLimit: number;
    lowStockLimit: number;
  };
  readOnly: boolean;
}

export const DEFAULT_DASHBOARD_FILTERS: DashboardFilters = {
  from: '',
  to: '',
  topLimit: 5,
  lowStockLimit: 10,
};

export const STATUS_META: Record<OrderStatusKey, { label: string; badgeClass: string; barClass: string }> = {
  PENDING: { label: 'Chờ xác nhận', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200', barClass: 'bg-amber-500' },
  CONFIRMED: { label: 'Đã xác nhận', badgeClass: 'bg-blue-50 text-blue-800 border-blue-200', barClass: 'bg-blue-500' },
  PROCESSING: { label: 'Đang xử lý', badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200', barClass: 'bg-indigo-500' },
  SHIPPING: { label: 'Đang giao hàng', badgeClass: 'bg-purple-50 text-purple-800 border-purple-200', barClass: 'bg-purple-500' },
  COMPLETED: { label: 'Hoàn tất', badgeClass: 'bg-green-50 text-green-800 border-green-200', barClass: 'bg-green-600' },
  CANCELLED: { label: 'Đã hủy', badgeClass: 'bg-red-50 text-red-800 border-red-200', barClass: 'bg-red-500' },
};

export type DatePreset = 'all' | '7d' | '30d';

export type TrendDirection = 'up' | 'down' | 'flat';

export interface TrendIndicator {
  direction: TrendDirection;
  label: string;
  srText: string;
}

const DAY_MS = 86_400_000;
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const MIN_ALLOWED_DATE = '2000-01-01';
const trendPercentFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

export function formatIsoDateUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Formats a timestamp as an ISO calendar date (`YYYY-MM-DD`) in Vietnam time (fixed UTC+7). */
export function formatIsoDateVietnam(date: Date): string {
  return new Date(date.getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
}

/** Formats an ISO calendar date (`YYYY-MM-DD`) as Vietnamese `dd/MM/yyyy` without timezone conversion. */
export function formatDisplayDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

/** Computes Vietnam-time (UTC+7) date range matching Backend's calendar window. */
export function datePresetRange(preset: DatePreset, now = new Date()): { from: string; to: string } {
  if (preset === 'all') return { from: '', to: '' };
  const todayIso = formatIsoDateVietnam(now);
  const endMs = Date.parse(`${todayIso}T00:00:00Z`);
  const daysBack = preset === '7d' ? 6 : 29;
  const startIso = formatIsoDateUtc(new Date(endMs - daysBack * DAY_MS));
  return { from: startIso, to: todayIso };
}

function isValidCalendarDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validateDateRange(
  from: string,
  to: string,
  today = formatIsoDateVietnam(new Date()),
): string | null {
  if (from && !isValidCalendarDate(from)) return 'Ngày bắt đầu không hợp lệ (định dạng YYYY-MM-DD).';
  if (to && !isValidCalendarDate(to)) return 'Ngày kết thúc không hợp lệ (định dạng YYYY-MM-DD).';
  if (from) {
    const year = Number(from.slice(0, 4));
    if (year < 2000 || year > 2100) return 'Ngày bắt đầu phải nằm trong khoảng năm 2000 đến 2100.';
  }
  if (to) {
    const year = Number(to.slice(0, 4));
    if (year < 2000 || year > 2100) return 'Ngày kết thúc phải nằm trong khoảng năm 2000 đến 2100.';
  }
  if (from && from > today) return 'Ngày bắt đầu không được lớn hơn ngày hiện tại.';
  if (from && to && from > to) return 'Ngày bắt đầu không được lớn hơn ngày kết thúc.';
  return null;
}

/**
 * Computes the immediately preceding Vietnam-time (UTC+7) date range of equal length for period-over-period comparison.
 * Returns `null` when `from` is missing/invalid, the effective range is inverted, or the previous
 * range starts before `2000-01-01` (rejected by the backend).
 */
export function previousDateRange(
  from: string,
  to: string,
  now = new Date(),
): { from: string; to: string } | null {
  if (!from || !isValidCalendarDate(from)) return null;
  const todayIso = formatIsoDateVietnam(now);
  let effectiveTo = todayIso;
  if (to) {
    if (!isValidCalendarDate(to)) return null;
    effectiveTo = to > todayIso ? todayIso : to;
  }
  if (from > effectiveTo) return null;

  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${effectiveTo}T00:00:00Z`);
  const days = Math.round((toMs - fromMs) / DAY_MS) + 1;
  const prevToMs = fromMs - DAY_MS;
  const prevFromMs = prevToMs - (days - 1) * DAY_MS;
  const prevFrom = formatIsoDateUtc(new Date(prevFromMs));
  if (prevFrom < MIN_ALLOWED_DATE) return null;
  const prevTo = formatIsoDateUtc(new Date(prevToMs));
  return { from: prevFrom, to: prevTo };
}

/** Computes a formatted Vietnamese period-over-period trend without dividing by zero. */
export function computeTrend(current: number, previous: number): TrendIndicator {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || current === previous) {
    return {
      direction: 'flat',
      label: '0%',
      srText: 'Không đổi so với kỳ trước (0%)',
    };
  }
  if (previous === 0) {
    if (current > 0) {
      return {
        direction: 'up',
        label: 'Mới',
        srText: 'Tăng mới so với kỳ trước',
      };
    }
    return {
      direction: 'down',
      label: 'Giảm',
      srText: 'Giảm so với kỳ trước',
    };
  }
  const diff = current - previous;
  const direction: TrendDirection = diff > 0 ? 'up' : 'down';
  const rawPct = (Math.abs(diff) / Math.abs(previous)) * 100;
  const rounded = Math.round(rawPct * 10) / 10;
  const label = rounded === 0 ? '<0,1%' : `${trendPercentFormat.format(rounded)}%`;
  const srText = direction === 'up'
    ? `Tăng ${label} so với kỳ trước`
    : `Giảm ${label} so với kỳ trước`;
  return { direction, label, srText };
}

/** Scoped by currentUserId so switching accounts never flashes another account's analytics cache. */
export function dashboardQueryKey(userId: number | undefined, filters: DashboardFilters) {
  return ['dashboard-summary', userId ?? 'anonymous', filters.from, filters.to, filters.topLimit, filters.lowStockLimit] as const;
}

export async function fetchDashboardSummary(
  getToken: () => Promise<string | null>,
  filters: DashboardFilters,
  signal?: AbortSignal,
): Promise<DashboardSummary> {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập lại.');
  const response = await api.get<{ data: DashboardSummary }>('/staff/dashboard/summary', {
    headers: { Authorization: `Bearer ${token}` },
    signal,
    notifyOnError: false,
    params: {
      from: filters.from || undefined,
      to: filters.to || undefined,
      topLimit: filters.topLimit,
      lowStockLimit: filters.lowStockLimit,
    },
  });
  return response.data.data;
}

export function dashboardError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const apiError = error.response?.data?.error;
    const code = typeof apiError?.code === 'string' ? apiError.code : null;
    if (code === 'VALIDATION_ERROR' && typeof apiError?.message === 'string') {
      return apiError.message;
    }
    if (code === 'AUTH_FORBIDDEN') {
      return 'Bạn không có quyền xem Dashboard doanh thu và đơn hàng.';
    }
    if (code === 'AUTH_ACCOUNT_LOCKED') {
      return 'Tài khoản của bạn đang bị khóa. Vui lòng liên hệ hỗ trợ.';
    }
  }
  return getApiErrorMessage(error);
}
