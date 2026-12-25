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
import type { DailyRevenuePoint, DashboardFilters, DatePreset, OrderStatusKey } from '../lib/dashboard';
import { formatPrice } from '../lib/productSearch';

const control = 'rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-900 transition hover:border-zinc-400 disabled:opacity-50';
const ACTIVE_ORDER_STATUSES: ReadonlySet<OrderStatusKey> = new Set(['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPING']);

function buildDailySeries(points: DailyRevenuePoint[]): { date: string; time: number; revenue: number; completedOrders: number }[] {
  const parsed = points
    .map((pt) => ({ ...pt, time: Date.parse(`${pt.date}T00:00:00Z`) }))
    .filter((pt) => Number.isFinite(pt.time))
    .sort((a, b) => a.time - b.time);

  if (parsed.length <= 1) return parsed;

  const DAY_MS = 86_400_000;
  const result: { date: string; time: number; revenue: number; completedOrders: number }[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const current = parsed[i];
    result.push(current);
    const next = parsed[i + 1];
    if (!next) continue;

    const gapDays = Math.round((next.time - current.time) / DAY_MS);
    if (gapDays > 1) {
      const startGapTime = current.time + DAY_MS;
      result.push({
        date: new Date(startGapTime).toISOString().slice(0, 10),
        time: startGapTime,
        revenue: 0,
        completedOrders: 0,
      });
      if (gapDays > 2) {
        const endGapTime = next.time - DAY_MS;
        result.push({
          date: new Date(endGapTime).toISOString().slice(0, 10),
          time: endGapTime,
          revenue: 0,
          completedOrders: 0,
        });
      }
    }
  }
  return result;
}

function RevenueAreaChart({ points }: { points: DailyRevenuePoint[] }) {
  const series = buildDailySeries(points);
  const maxRevenue = Math.max(0, ...series.map((p) => p.revenue));
  const width = 640;
  const height = 180;
  const padX = 24;
  const padTop = 18;
  const padBottom = 26;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const minTime = series[0]?.time ?? 0;
  const maxTime = series[series.length - 1]?.time ?? 0;
  const timeSpan = maxTime - minTime;

  const coords = series.map((pt) => {
    const x = timeSpan > 0 ? padX + ((pt.time - minTime) / timeSpan) * chartW : width / 2;
    const ratio = maxRevenue > 0 ? pt.revenue / maxRevenue : 0;
    const y = padTop + chartH - ratio * chartH;
    return { x, y, pt };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = coords.length > 0
    ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)} ${(padTop + chartH).toFixed(1)} L${coords[0].x.toFixed(1)} ${(padTop + chartH).toFixed(1)} Z`
    : '';

  return (
    <div className="space-y-4">
      {coords.length >= 2 && (
        <div className="w-full overflow-hidden rounded-xl bg-zinc-50/60 p-2">
          <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" aria-hidden="true">
            <defs>
              <linearGradient id="soopiRevGrad" x1="0" y1="0" x2="0" y2={padTop + chartH}>
                <stop offset="0%" stopColor="#0f766e" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#0f766e" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {[0, 0.33, 0.66, 1].map((t) => {
              const y = padTop + chartH * t;
              return <line key={t} x1={padX} y1={y} x2={width - padX} y2={y} stroke="#e4e4e7" strokeDasharray="4 4" />;
            })}
            <path d={areaPath} fill="url(#soopiRevGrad)" />
            <path d={linePath} fill="none" stroke="#0f766e" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            {coords.filter((c) => c.pt.revenue > 0).map((c) => (
              <circle key={c.pt.date} cx={c.x} cy={c.y} r="3.5" fill="#ffffff" stroke="#0f766e" strokeWidth="2" />
            ))}
            {coords.length > 0 && (
              <>
                <text x={coords[0].x} y={height - 6} fontSize="10" fill="#71717a" textAnchor="start">
                  {coords[0].pt.date}
                </text>
                <text x={coords[coords.length - 1].x} y={height - 6} fontSize="10" fill="#71717a" textAnchor="end">
                  {coords[coords.length - 1].pt.date}
                </text>
              </>
            )}
          </svg>
        </div>
      )}

      <ul className="space-y-2.5">
        {points.map((point) => {
          const widthPct = maxRevenue > 0 ? Math.max(4, Math.round((point.revenue / maxRevenue) * 100)) : 0;
          return (
            <li key={point.date} className="grid grid-cols-[96px_1fr_auto] items-center gap-3 text-sm">
              <span className="font-mono text-xs text-zinc-500">{point.date}</span>
              <div className="h-2.5 overflow-hidden rounded-full bg-zinc-100" aria-hidden="true">
                <div className="h-full rounded-full bg-teal-600" style={{ width: `${widthPct}%` }} />
              </div>
              <span className="text-right font-mono text-xs font-semibold text-zinc-800">
                {`${formatPrice(point.revenue)} (${point.completedOrders} đơn)`}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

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

  return (
    <section className="mx-auto max-w-7xl space-y-5 text-left text-zinc-950">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="m-0! text-2xl! font-extrabold! tracking-tight! text-zinc-950!">
              Dashboard doanh thu &amp; đơn hàng
            </h1>
            {readOnly && (
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                Chế độ chỉ xem (Staff)
              </span>
            )}
          </div>
          <p className="text-sm text-zinc-500" role="status" aria-live="polite">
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
      <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200/80 bg-white p-3.5 shadow-xs lg:flex-row lg:items-end lg:justify-between">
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
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                activePreset === preset
                  ? 'bg-zinc-950 text-white'
                  : 'border border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-900 hover:bg-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <form className="flex flex-wrap items-end gap-2" onSubmit={submitCustomRange}>
          <label className="flex flex-col text-xs font-semibold text-zinc-600">
            Từ ngày (UTC)
            <input
              type="date"
              aria-label="Từ ngày"
              value={fromDraft}
              onChange={(event) => { setFromDraft(event.target.value); setValidationError(null); }}
              className={`${control} mt-1 text-xs`}
            />
          </label>
          <label className="flex flex-col text-xs font-semibold text-zinc-600">
            Đến ngày (UTC)
            <input
              type="date"
              aria-label="Đến ngày"
              value={toDraft}
              onChange={(event) => { setToDraft(event.target.value); setValidationError(null); }}
              className={`${control} mt-1 text-xs`}
            />
          </label>
          <button
            type="submit"
            className="rounded-xl bg-zinc-950 px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-zinc-800"
          >
            Áp dụng
          </button>
        </form>
      </div>

      {validationError && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {validationError}
        </p>
      )}

      {query.isError && (
        <div role="alert" className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p>{dashboardError(query.error)}</p>
          <button type="button" className={control} onClick={() => { void query.refetch(); }}>
            Thử lại
          </button>
        </div>
      )}

      {data && !query.isError && (
        <>
          {/* 4 Soft Pastel KPI Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Chỉ số tổng quan">
            <article className="flex min-w-0 flex-col justify-between rounded-2xl border border-sky-100 bg-[#eef8fc] p-4">
              <p className="text-xs font-semibold text-zinc-600">Doanh thu thực thu</p>
              <div className="mt-3 min-w-0">
                <p className="break-words font-mono text-xl font-extrabold text-zinc-950">{formatPrice(data.totalRevenue)}</p>
                <p className="mt-1 text-[11px] text-zinc-500">Đơn COMPLETED theo ngày hoàn tất (BR-OMS-02)</p>
              </div>
            </article>

            <article className="flex min-w-0 flex-col justify-between rounded-2xl border border-emerald-100 bg-[#effbf3] p-4">
              <p className="text-xs font-semibold text-zinc-600">Đơn hoàn tất trong kỳ</p>
              <div className="mt-3 min-w-0">
                <p className="font-mono text-2xl font-extrabold text-zinc-950">{data.completedOrders}</p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  {`TB/đơn hoàn tất: ${formatPrice(data.averageOrderValue)} · Theo ngày hoàn tất`}
                </p>
              </div>
            </article>

            <article className="flex min-w-0 flex-col justify-between rounded-2xl border border-indigo-100 bg-[#f3f4ff] p-4">
              <p className="text-xs font-semibold text-zinc-600">Tổng đơn phát sinh</p>
              <div className="mt-3 min-w-0">
                <p className="font-mono text-2xl font-extrabold text-zinc-950">{data.totalOrders}</p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  {`Đang vận hành: ${inProgressOrders} · Lọc theo ngày tạo đơn`}
                </p>
              </div>
            </article>

            <article
              className={`flex min-w-0 flex-col justify-between rounded-2xl border p-4 ${
                data.lowStockTotalCount > 0
                  ? 'border-rose-200 bg-[#fdf4f2]'
                  : 'border-zinc-200 bg-white'
              }`}
            >
              <p className="text-xs font-semibold text-zinc-600">SKU sắp hết / hết hàng</p>
              <div className="mt-3 min-w-0">
                <p className={`font-mono text-2xl font-extrabold ${data.lowStockTotalCount > 0 ? 'text-rose-700' : 'text-zinc-950'}`}>
                  {data.lowStockTotalCount}
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">Tồn kho ≤ ngưỡng cảnh báo (SKU đang hoạt động)</p>
              </div>
            </article>
          </div>

          {/* 2-Column Main Analytics Grid */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.6fr_1fr]">
            {/* Daily Realized Revenue Trend */}
            <section className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-5" aria-label="Doanh thu thực thu theo ngày">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="m-0! text-base! font-bold! tracking-tight! text-zinc-950!">
                    Xu hướng doanh thu thực thu theo ngày hoàn tất (COMPLETED)
                  </h2>
                  <p className="mt-0.5 font-mono text-lg font-extrabold text-zinc-950">
                    {formatPrice(data.totalRevenue)}
                  </p>
                </div>
              </div>
              {data.revenueByDate.length === 0 ? (
                <p className="py-6 text-center text-sm text-zinc-500">
                  Chưa có đơn hàng hoàn tất trong khoảng thời gian đã chọn.
                </p>
              ) : (
                <RevenueAreaChart points={data.revenueByDate} />
              )}
            </section>

            {/* 6 Order Statuses Breakdown */}
            <section className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-5" aria-label="Số lượng đơn hàng theo 6 trạng thái">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="m-0! text-base! font-bold! tracking-tight! text-zinc-950!">
                  Phân bổ đơn phát sinh theo 6 trạng thái
                </h2>
                <span className="text-xs text-zinc-500">Lọc theo ngày tạo đơn</span>
              </div>
              <div className="space-y-3.5">
                {data.ordersByStatus.map((entry) => {
                  const meta = STATUS_META[entry.status];
                  const pct = data.totalOrders > 0 ? Math.round((entry.count / data.totalOrders) * 100) : 0;
                  return (
                    <div key={entry.status} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                        <span className="font-mono text-xs font-bold text-zinc-900">
                          {entry.count} <span className="font-normal text-zinc-500">({`${pct}% · ${entry.status}`})</span>
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100" aria-hidden="true">
                        <div className={`h-full rounded-full ${meta.barClass}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Operational Tables: Top Selling & Low Stock */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            {/* Top Selling Products */}
            <section className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-5" aria-label="Top linh kiện bán chạy">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0! text-base! font-bold! tracking-tight! text-zinc-950!">
                  Top linh kiện bán chạy
                </h2>
                <span className="text-xs text-zinc-500">Chỉ tính đơn COMPLETED</span>
              </div>

              {data.topSellingProducts.length === 0 ? (
                <p className="text-sm text-zinc-500">Chưa có dữ liệu bán chạy trong khoảng thời gian này.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-zinc-200 bg-zinc-50/70 text-[11.5px] font-semibold uppercase tracking-wide text-zinc-500">
                        <th className="rounded-l-lg py-2.5 pl-3 pr-3">Linh kiện / SKU</th>
                        <th className="px-2 py-2.5 text-right">Đã bán</th>
                        <th className="px-2 py-2.5 text-right">Doanh số</th>
                        <th className="rounded-r-lg py-2.5 pl-2 pr-3 text-right">Tồn</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {data.topSellingProducts.map((item) => (
                        <tr key={item.variantId} className="hover:bg-zinc-50/60">
                          <td className="py-3 pl-3 pr-3">
                            <p className="font-semibold text-zinc-900">{item.productName}</p>
                            <p className="font-mono text-xs text-zinc-500">{`${item.variantName} · ${item.sku}`}</p>
                          </td>
                          <td className="px-2 py-3 text-right font-mono font-bold text-zinc-900">{item.totalQuantitySold}</td>
                          <td className="px-2 py-3 text-right font-mono font-semibold text-emerald-700">{formatPrice(item.totalRevenue)}</td>
                          <td className="py-3 pl-2 pr-3 text-right font-mono text-zinc-700">{item.currentStock}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Low Stock Variants */}
            <section className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-5" aria-label="Sản phẩm sắp hết hàng">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0! text-base! font-bold! tracking-tight! text-zinc-950!">
                  Sản phẩm sắp hết hàng (Low Stock)
                </h2>
                <span className="font-mono text-xs font-semibold text-zinc-500">{`${data.lowStockVariants.length} / ${data.lowStockTotalCount} SKU`}</span>
              </div>

              {data.lowStockVariants.length === 0 ? (
                <p className="text-sm text-emerald-700">Tất cả biến thể đang kinh doanh đều có tồn kho trên ngưỡng cảnh báo.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-zinc-200 bg-zinc-50/70 text-[11.5px] font-semibold uppercase tracking-wide text-zinc-500">
                        <th className="rounded-l-lg py-2.5 pl-3 pr-3">Linh kiện / SKU</th>
                        <th className="px-2 py-2.5 text-right">Tồn / Ngưỡng</th>
                        <th className="px-2 py-2.5 text-right">Giá bán</th>
                        {isAdmin && <th className="rounded-r-lg py-2.5 pl-2 pr-3 text-right">Quản lý</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {data.lowStockVariants.map((item) => {
                        const outOfStock = item.stockQuantity <= 0;
                        return (
                          <tr key={item.variantId} className="hover:bg-zinc-50/60">
                            <td className="py-3 pl-3 pr-3">
                              <p className="font-semibold text-zinc-900">{item.productName}</p>
                              <p className="font-mono text-xs text-zinc-500">{`${item.variantName} · ${item.sku}`}</p>
                            </td>
                            <td className="px-2 py-3 text-right">
                              <span
                                className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                  outOfStock ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {outOfStock ? 'Hết hàng (0)' : `${item.stockQuantity} / ${item.lowStockThreshold}`}
                              </span>
                            </td>
                            <td className="px-2 py-3 text-right font-mono text-zinc-800">{formatPrice(item.salePrice)}</td>
                            {isAdmin && (
                              <td className="py-3 pl-2 pr-3 text-right">
                                <Link
                                  to={`/admin/products/${item.productId}`}
                                  className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-semibold text-zinc-800 transition hover:border-zinc-900"
                                >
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
