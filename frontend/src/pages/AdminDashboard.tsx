import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAuthContext } from '../hooks/useAuthContext';
import {
  DEFAULT_DASHBOARD_FILTERS,
  STATUS_META,
  dashboardError,
  dashboardQueryKey,
  datePresetRange,
  fetchDashboardSummary,
  validateDateRange,
} from '../lib/dashboard';
import type { DashboardFilters, DatePreset, OrderStatusKey } from '../lib/dashboard';
import { formatPrice } from '../lib/productSearch';

const control = 'rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-50';
const ACTIVE_ORDER_STATUSES: ReadonlySet<OrderStatusKey> = new Set(['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPING']);

/**
 * N1-42 / BF-08 / FR-OMS-04: Basic revenue & order operational dashboard.
 * Accessible to ADMIN (full panel) and STAFF (Read-only mode per RBAC Matrix).
 */
export function AdminDashboard() {
  const { isLoaded, isSignedIn, isAdmin, isStaff, isStaffOrAdmin, currentUserId, getToken } = useAuthContext();
  const [filters, setFilters] = useState<DashboardFilters>(DEFAULT_DASHBOARD_FILTERS);
  const [activePreset, setActivePreset] = useState<DatePreset | 'custom'>('all');
  const [fromDraft, setFromDraft] = useState('');
  const [toDraft, setToDraft] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const canQuery = isLoaded && isSignedIn && Boolean(isStaffOrAdmin || isAdmin);

  const query = useQuery({
    queryKey: dashboardQueryKey(currentUserId, filters),
    queryFn: ({ signal }) => fetchDashboardSummary(getToken, filters, signal),
    enabled: canQuery,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const data = query.data;
  const readOnly = Boolean(isStaff || data?.readOnly);

  function applyPreset(preset: DatePreset) {
    const range = datePresetRange(preset);
    setActivePreset(preset);
    setFromDraft(range.from);
    setToDraft(range.to);
    setValidationError(null);
    setFilters((prev) => ({ ...prev, from: range.from, to: range.to }));
  }

  function submitCustomRange(event: FormEvent) {
    event.preventDefault();
    const error = validateDateRange(fromDraft.trim(), toDraft.trim());
    if (error) {
      setValidationError(error);
      return;
    }
    setValidationError(null);
    setActivePreset(fromDraft || toDraft ? 'custom' : 'all');
    setFilters((prev) => ({ ...prev, from: fromDraft.trim(), to: toDraft.trim() }));
  }

  const inProgressOrders = (data?.ordersByStatus ?? [])
    .filter((entry) => ACTIVE_ORDER_STATUSES.has(entry.status))
    .reduce((sum, entry) => sum + entry.count, 0);

  const maxDailyRevenue = Math.max(0, ...(data?.revenueByDate.map((p) => p.revenue) ?? [0]));

  return (
    <section className="mx-auto max-w-7xl space-y-6 rounded-lg bg-white p-4 text-left text-gray-900 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="m-0! text-2xl! font-bold! tracking-normal! text-gray-900!">
              Dashboard doanh thu &amp; đơn hàng
            </h1>
            {readOnly && (
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                Chế độ chỉ xem (Staff)
              </span>
            )}
          </div>
          <p className="text-sm text-gray-600" role="status" aria-live="polite">
            {query.isPending && !data
              ? 'Đang tải dữ liệu thống kê...'
              : `Doanh thu thực tế chỉ tính trên các đơn hàng Hoàn tất (COMPLETED)${query.isFetching ? ' · Đang cập nhật...' : ''}`}
          </p>
        </div>

        <button
          type="button"
          className={control}
          disabled={query.isFetching}
          onClick={() => { void query.refetch(); }}
        >
          Làm mới
        </button>
      </header>

      {/* Date Filter Bar */}
      <div className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-gray-50 p-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Chọn nhanh khoảng thời gian">
          {([
            ['all', 'Tất cả thời gian'],
            ['7d', '7 ngày gần nhất'],
            ['30d', '30 ngày gần nhất'],
          ] as const).map(([preset, label]) => (
            <button
              key={preset}
              type="button"
              onClick={() => applyPreset(preset)}
              className={`rounded border px-3 py-1.5 text-sm font-medium ${
                activePreset === preset
                  ? 'border-gray-900 bg-gray-900 text-white'
                  : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <form className="flex flex-wrap items-end gap-2" onSubmit={submitCustomRange}>
          <label className="flex flex-col text-xs font-medium text-gray-700">
            Từ ngày (UTC)
            <input
              type="date"
              aria-label="Từ ngày"
              value={fromDraft}
              onChange={(event) => { setFromDraft(event.target.value); setValidationError(null); }}
              className={`${control} mt-1`}
            />
          </label>
          <label className="flex flex-col text-xs font-medium text-gray-700">
            Đến ngày (UTC)
            <input
              type="date"
              aria-label="Đến ngày"
              value={toDraft}
              onChange={(event) => { setToDraft(event.target.value); setValidationError(null); }}
              className={`${control} mt-1`}
            />
          </label>
          <button type="submit" className="rounded bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-800">
            Áp dụng
          </button>
        </form>
      </div>

      {validationError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {validationError}
        </p>
      )}

      {query.isError && (
        <div role="alert" className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p>{dashboardError(query.error)}</p>
          <button type="button" className={control} onClick={() => { void query.refetch(); }}>
            Thử lại
          </button>
        </div>
      )}

      {data && !query.isError && (
        <>
          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Chỉ số tổng quan">
            <article className="rounded-lg border border-gray-200 bg-white p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Doanh thu thực thu</p>
              <p className="mt-2 text-2xl font-bold text-green-700">{formatPrice(data.totalRevenue)}</p>
              <p className="mt-1 text-xs text-gray-500">Đơn COMPLETED theo ngày hoàn tất (BR-OMS-02)</p>
            </article>

            <article className="rounded-lg border border-gray-200 bg-white p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Đơn hoàn tất trong kỳ</p>
              <p className="mt-2 text-2xl font-bold text-gray-900">{data.completedOrders}</p>
              <p className="mt-1 text-xs text-gray-500">
                {`TB/đơn hoàn tất: ${formatPrice(data.averageOrderValue)} · Theo ngày hoàn tất`}
              </p>
            </article>

            <article className="rounded-lg border border-gray-200 bg-white p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Tổng đơn phát sinh</p>
              <p className="mt-2 text-2xl font-bold text-blue-700">{data.totalOrders}</p>
              <p className="mt-1 text-xs text-gray-500">
                {`Đang vận hành: ${inProgressOrders} · Lọc theo ngày tạo đơn`}
              </p>
            </article>

            <article className={`rounded-lg border p-4 ${data.lowStockTotalCount > 0 ? 'border-amber-300 bg-amber-50' : 'border-gray-200 bg-white'}`}>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-600">SKU sắp hết / hết hàng</p>
              <p className={`mt-2 text-2xl font-bold ${data.lowStockTotalCount > 0 ? 'text-amber-800' : 'text-gray-900'}`}>
                {data.lowStockTotalCount}
              </p>
              <p className="mt-1 text-xs text-gray-600">Tồn kho ≤ ngưỡng cảnh báo (SKU đang hoạt động)</p>
            </article>
          </div>

          {/* 6 Order Statuses Breakdown */}
          <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4" aria-label="Số lượng đơn hàng theo 6 trạng thái">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="m-0! text-lg! font-semibold! tracking-normal! text-gray-900!">
                Phân bổ đơn phát sinh theo 6 trạng thái
              </h2>
              <span className="text-xs text-gray-500">Lọc theo ngày tạo đơn</span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.ordersByStatus.map((entry) => {
                const meta = STATUS_META[entry.status];
                const pct = data.totalOrders > 0 ? Math.round((entry.count / data.totalOrders) * 100) : 0;
                return (
                  <div key={entry.status} className="space-y-2 rounded border border-gray-200 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`rounded border px-2 py-0.5 text-xs font-medium ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      <span className="text-lg font-bold text-gray-900">{entry.count}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
                      <div className={`h-full rounded-full ${meta.barClass}`} style={{ width: `${pct}%` }} />
                    </div>
                    <p className="text-xs text-gray-500">{`${pct}% tổng đơn phát sinh (${entry.status})`}</p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Daily Realized Revenue Trend */}
          <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4" aria-label="Doanh thu thực thu theo ngày">
            <h2 className="m-0! text-lg! font-semibold! tracking-normal! text-gray-900!">
              Xu hướng doanh thu thực thu theo ngày hoàn tất (COMPLETED)
            </h2>
            {data.revenueByDate.length === 0 ? (
              <p className="text-sm text-gray-500">Chưa có đơn hàng hoàn tất trong khoảng thời gian đã chọn.</p>
            ) : (
              <ul className="space-y-2">
                {data.revenueByDate.map((point) => {
                  const widthPct = maxDailyRevenue > 0 ? Math.max(4, Math.round((point.revenue / maxDailyRevenue) * 100)) : 0;
                  return (
                    <li key={point.date} className="grid grid-cols-[100px_1fr_auto] items-center gap-3 text-sm">
                      <span className="font-mono text-xs text-gray-600">{point.date}</span>
                      <div className="h-4 overflow-hidden rounded bg-gray-100" aria-hidden="true">
                        <div className="h-full rounded bg-green-600" style={{ width: `${widthPct}%` }} />
                      </div>
                      <span className="text-right text-xs font-medium text-gray-800">
                        {`${formatPrice(point.revenue)} (${point.completedOrders} đơn)`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Operational Tables: Top Selling & Low Stock */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            {/* Top Selling Products */}
            <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4" aria-label="Top linh kiện bán chạy">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0! text-lg! font-semibold! tracking-normal! text-gray-900!">
                  Top linh kiện bán chạy
                </h2>
                <span className="text-xs text-gray-500">Chỉ tính đơn COMPLETED</span>
              </div>

              {data.topSellingProducts.length === 0 ? (
                <p className="text-sm text-gray-500">Chưa có dữ liệu bán chạy trong khoảng thời gian này.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-gray-200 text-xs uppercase text-gray-500">
                        <th className="py-2 pr-3">Linh kiện / SKU</th>
                        <th className="py-2 px-2 text-right">Đã bán</th>
                        <th className="py-2 px-2 text-right">Doanh số</th>
                        <th className="py-2 pl-2 text-right">Tồn</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {data.topSellingProducts.map((item) => (
                        <tr key={item.variantId}>
                          <td className="py-2.5 pr-3">
                            <p className="font-medium text-gray-900">{item.productName}</p>
                            <p className="text-xs text-gray-500">{`${item.variantName} · ${item.sku}`}</p>
                          </td>
                          <td className="py-2.5 px-2 text-right font-semibold text-gray-900">{item.totalQuantitySold}</td>
                          <td className="py-2.5 px-2 text-right font-medium text-green-700">{formatPrice(item.totalRevenue)}</td>
                          <td className="py-2.5 pl-2 text-right text-gray-700">{item.currentStock}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Low Stock Variants */}
            <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4" aria-label="Sản phẩm sắp hết hàng">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0! text-lg! font-semibold! tracking-normal! text-gray-900!">
                  Sản phẩm sắp hết hàng (Low Stock)
                </h2>
                <span className="text-xs text-gray-500">{`${data.lowStockVariants.length} / ${data.lowStockTotalCount} SKU`}</span>
              </div>

              {data.lowStockVariants.length === 0 ? (
                <p className="text-sm text-green-700">Tất cả biến thể đang kinh doanh đều có tồn kho trên ngưỡng cảnh báo.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-gray-200 text-xs uppercase text-gray-500">
                        <th className="py-2 pr-3">Linh kiện / SKU</th>
                        <th className="py-2 px-2 text-right">Tồn / Ngưỡng</th>
                        <th className="py-2 px-2 text-right">Giá bán</th>
                        {isAdmin && <th className="py-2 pl-2 text-right">Quản lý</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {data.lowStockVariants.map((item) => {
                        const outOfStock = item.stockQuantity <= 0;
                        return (
                          <tr key={item.variantId}>
                            <td className="py-2.5 pr-3">
                              <p className="font-medium text-gray-900">{item.productName}</p>
                              <p className="text-xs text-gray-500">{`${item.variantName} · ${item.sku}`}</p>
                            </td>
                            <td className="py-2.5 px-2 text-right">
                              <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${
                                outOfStock ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'
                              }`}>
                                {outOfStock ? 'Hết hàng (0)' : `${item.stockQuantity} / ${item.lowStockThreshold}`}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-right text-gray-800">{formatPrice(item.salePrice)}</td>
                            {isAdmin && (
                              <td className="py-2.5 pl-2 text-right">
                                <Link to={`/admin/products/${item.productId}`} className="text-xs font-medium text-blue-700 hover:underline">
                                  Xem SP
                                </Link>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  );
}
