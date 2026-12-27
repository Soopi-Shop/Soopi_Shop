import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { DatePicker } from '../components/DatePicker';
import { InfoHint } from '../components/InfoHint';
import { useAuthContext } from '../hooks/useAuthContext';
import {
  DEFAULT_DASHBOARD_FILTERS,
  STATUS_META,
  computeTrend,
  dashboardError,
  dashboardQueryKey,
  datePresetRange,
  fetchDashboardSummary,
  formatDisplayDate,
  formatIsoDateUtc,
  previousDateRange,
  validateDateRange,
} from '../lib/dashboard';
import type {
  DailyRevenuePoint,
  DashboardFilters,
  DatePreset,
  OrderStatusKey,
  TrendIndicator,
} from '../lib/dashboard';
import { formatPrice } from '../lib/productSearch';

const control = 'rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-900 transition hover:border-zinc-400 disabled:opacity-50';
const ACTIVE_ORDER_STATUSES: ReadonlySet<OrderStatusKey> = new Set(['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPING']);

function findDuplicateProductNames(items: readonly { productName: string }[]): Set<string> {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(item.productName, (counts.get(item.productName) ?? 0) + 1);
  }
  const duplicates = new Set<string>();
  for (const [name, count] of counts) {
    if (count > 1) duplicates.add(name);
  }
  return duplicates;
}

function formatTableProductName(
  item: { productName: string; variantName: string },
  duplicates: ReadonlySet<string>,
): string {
  if (duplicates.has(item.productName) && item.variantName.trim()) {
    return `${item.productName} – ${item.variantName}`;
  }
  return item.productName;
}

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

function TrendBadge({ trend }: { trend: TrendIndicator }) {
  const colorClass = trend.direction === 'up'
    ? 'text-emerald-700'
    : trend.direction === 'down'
      ? 'text-rose-700'
      : 'text-zinc-500';

  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${colorClass}`}>
      {trend.direction === 'up' && (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5m0 0-5 5m5-5 5 5" />
        </svg>
      )}
      {trend.direction === 'down' && (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14m0 0-5-5m5 5 5-5" />
        </svg>
      )}
      {trend.direction === 'flat' && (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14" />
        </svg>
      )}
      <span aria-hidden="true">{trend.label}</span>
      <span className="sr-only">{trend.srText}</span>
    </span>
  );
}

interface KpiCardProps {
  title: string;
  value: string;
  hint: string;
  trend: TrendIndicator | null;
  cardClass: string;
  valueClass?: string;
}

function KpiCard({ title, value, hint, trend, cardClass, valueClass = 'text-zinc-950' }: KpiCardProps) {
  return (
    <article className={`flex h-full min-w-0 flex-col justify-between rounded-2xl border p-4 ${cardClass}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-h-6 pt-0.5 text-xs font-semibold text-zinc-600">{title}</p>
        <InfoHint label={title} content={hint} />
      </div>
      <p className={`mt-3 truncate text-xl font-extrabold leading-7 tabular-nums ${valueClass}`}>
        {value}
      </p>
      <div className="mt-2 flex min-h-5 items-center">
        {trend ? <TrendBadge trend={trend} /> : null}
      </div>
    </article>
  );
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
                  {formatDisplayDate(coords[0].pt.date)}
                </text>
                <text x={coords[coords.length - 1].x} y={height - 6} fontSize="10" fill="#71717a" textAnchor="end">
                  {formatDisplayDate(coords[coords.length - 1].pt.date)}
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
            <li key={point.date} className="grid min-w-0 grid-cols-[auto_1fr_auto] items-center gap-2 text-sm sm:gap-3">
              <span className="whitespace-nowrap text-sm tabular-nums text-zinc-500">{formatDisplayDate(point.date)}</span>
              <div className="h-2.5 min-w-0 overflow-hidden rounded-full bg-zinc-100" aria-hidden="true">
                <div className="h-full rounded-full bg-teal-600" style={{ width: `${widthPct}%` }} />
              </div>
              <span className="whitespace-nowrap text-right text-sm tabular-nums text-zinc-800">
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
  const [initialRange] = useState(() => datePresetRange('30d'));
  const [filters, setFilters] = useState<DashboardFilters>(() => ({
    ...DEFAULT_DASHBOARD_FILTERS,
    from: initialRange.from,
    to: initialRange.to,
  }));
  const [activePreset, setActivePreset] = useState<DatePreset | 'custom'>('30d');
  const [fromDraft, setFromDraft] = useState(initialRange.from);
  const [toDraft, setToDraft] = useState(initialRange.to);
  const [validationError, setValidationError] = useState<string | null>(null);
  const canQuery = isLoaded && isSignedIn && Boolean(isStaffOrAdmin || isAdmin);
  const [todayIso] = useState(() => formatIsoDateUtc(new Date()));

  const query = useQuery({
    queryKey: dashboardQueryKey(currentUserId, filters),
    queryFn: ({ signal }) => fetchDashboardSummary(getToken, filters, signal),
    enabled: canQuery,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const previousRange = useMemo(
    () => previousDateRange(filters.from, filters.to),
    [filters.from, filters.to],
  );
  const previousFilters = useMemo<DashboardFilters | null>(
    () => (previousRange ? { from: previousRange.from, to: previousRange.to, topLimit: 1, lowStockLimit: 1 } : null),
    [previousRange],
  );

  const previousQuery = useQuery({
    queryKey: previousFilters
      ? dashboardQueryKey(currentUserId, previousFilters)
      : (['dashboard-summary-previous-disabled', currentUserId ?? 'anonymous'] as const),
    queryFn: ({ signal }) => {
      if (!previousFilters) throw new Error('Không có kỳ so sánh.');
      return fetchDashboardSummary(getToken, previousFilters, signal);
    },
    enabled: canQuery && previousFilters !== null,
    retry: false,
  });

  const data = query.data;
  const previousData = !query.isPlaceholderData && previousRange && !previousQuery.isError
    ? previousQuery.data
    : undefined;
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
    const fromTrimmed = fromDraft.trim();
    const toTrimmed = toDraft.trim();
    const error = validateDateRange(fromTrimmed, toTrimmed);
    if (error) {
      setValidationError(error);
      return;
    }
    setValidationError(null);
    setActivePreset(fromTrimmed || toTrimmed ? 'custom' : 'all');
    setFilters((prev) => ({ ...prev, from: fromTrimmed, to: toTrimmed }));
  }

  const inProgressOrders = (data?.ordersByStatus ?? [])
    .filter((entry) => ACTIVE_ORDER_STATUSES.has(entry.status))
    .reduce((sum, entry) => sum + entry.count, 0);

  const comparisonSuffix = previousRange
    ? ` Biến động so với ${formatDisplayDate(previousRange.from)} – ${formatDisplayDate(previousRange.to)}.`
    : '';

  const isAnyFetching = query.isFetching || previousQuery.isFetching;
  const statusText = query.isPending && !data
    ? 'Đang tải dữ liệu thống kê...'
    : isAnyFetching
      ? 'Đang cập nhật...'
      : '';

  const fromMaxDate = toDraft && toDraft < todayIso ? toDraft : todayIso;
  const topDuplicateNames = useMemo(
    () => findDuplicateProductNames(data?.topSellingProducts ?? []),
    [data?.topSellingProducts],
  );
  const lowStockDuplicateNames = useMemo(
    () => findDuplicateProductNames(data?.lowStockVariants ?? []),
    [data?.lowStockVariants],
  );

  return (
    <section className="mx-auto w-full min-w-0 max-w-7xl space-y-5 text-left text-zinc-950">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="m-0! text-2xl! font-extrabold! tracking-tight! text-zinc-950!">
            Dashboard doanh thu &amp; đơn hàng
          </h1>
          {readOnly && (
            <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
              Chế độ chỉ xem
            </span>
          )}
        </div>

        <div className="flex items-center">
          <span
            className={`text-sm text-zinc-500${statusText ? ' mr-3' : ''}`}
            role="status"
            aria-live="polite"
          >
            {statusText}
          </span>
          <button
            type="button"
            className={`${control} shrink-0`}
            disabled={isAnyFetching}
            onClick={() => {
              void query.refetch();
              if (previousFilters) {
                void previousQuery.refetch();
              }
            }}
          >
            Làm mới
          </button>
        </div>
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
              aria-pressed={activePreset === preset}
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
          <DatePicker
            label="Từ ngày"
            value={fromDraft}
            onChange={(next) => {
              setFromDraft(next);
              setValidationError(null);
            }}
            min="2000-01-01"
            max={fromMaxDate}
            today={todayIso}
          />
          <DatePicker
            label="Đến ngày"
            value={toDraft}
            onChange={(next) => {
              setToDraft(next);
              setValidationError(null);
            }}
            min={fromDraft || '2000-01-01'}
            max="2100-12-31"
            today={todayIso}
          />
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
          <button
            type="button"
            className={control}
            onClick={() => {
              void query.refetch();
              if (previousFilters) {
                void previousQuery.refetch();
              }
            }}
          >
            Thử lại
          </button>
        </div>
      )}

      {data && !query.isError && (
        <>
          {/* 4 Soft Pastel KPI Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Chỉ số tổng quan">
            <KpiCard
              title="Doanh thu thực thu"
              value={formatPrice(data.totalRevenue)}
              hint={`Tổng tiền của các đơn đã hoàn tất, tính theo ngày hoàn tất.${comparisonSuffix}`}
              trend={previousData ? computeTrend(data.totalRevenue, previousData.totalRevenue) : null}
              cardClass="border-sky-100 bg-[#eef8fc]"
            />

            <KpiCard
              title="Đơn hoàn tất trong kỳ"
              value={String(data.completedOrders)}
              hint={`Số đơn hoàn tất trong khoảng thời gian đã chọn. Giá trị trung bình mỗi đơn: ${formatPrice(data.averageOrderValue)}.${comparisonSuffix}`}
              trend={previousData ? computeTrend(data.completedOrders, previousData.completedOrders) : null}
              cardClass="border-emerald-100 bg-[#effbf3]"
            />

            <KpiCard
              title="Tổng đơn phát sinh"
              value={String(data.totalOrders)}
              hint={`Số đơn được tạo trong khoảng thời gian đã chọn. Đang vận hành: ${inProgressOrders}.${comparisonSuffix}`}
              trend={previousData ? computeTrend(data.totalOrders, previousData.totalOrders) : null}
              cardClass="border-indigo-100 bg-[#f3f4ff]"
            />

            <KpiCard
              title="SKU sắp hết / hết hàng"
              value={String(data.lowStockTotalCount)}
              hint="Số SKU đang bán có tồn kho thấp, tính tại thời điểm hiện tại."
              trend={null}
              cardClass={data.lowStockTotalCount > 0 ? 'border-rose-200 bg-[#fdf4f2]' : 'border-zinc-200 bg-white'}
              valueClass={data.lowStockTotalCount > 0 ? 'text-rose-700' : 'text-zinc-950'}
            />
          </div>

          {/* 2-Column Main Analytics Grid */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.6fr_1fr]">
            {/* Daily Realized Revenue Trend */}
            <section className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5" aria-label="Doanh thu theo ngày">
              <h2 className="mt-0! mx-0! mb-4! text-base! font-bold! tracking-tight! text-zinc-950!">
                Doanh thu theo ngày
              </h2>
              {data.revenueByDate.length === 0 ? (
                <p className="py-6 text-center text-sm text-zinc-500">
                  Chưa có đơn hàng hoàn tất trong khoảng thời gian đã chọn.
                </p>
              ) : (
                <RevenueAreaChart points={data.revenueByDate} />
              )}
            </section>

            {/* 6 Order Statuses Breakdown */}
            <section className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5" aria-label="Đơn hàng theo trạng thái">
              <h2 className="mt-0! mx-0! mb-4! text-base! font-bold! tracking-tight! text-zinc-950!">
                Đơn hàng theo trạng thái
              </h2>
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
                        <span className="whitespace-nowrap text-sm font-bold tabular-nums text-zinc-900">
                          {entry.count}{' '}
                          <span className="font-normal text-zinc-500">{`(${pct}%)`}</span>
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

          {/* Operational Tables Stacked Vertically */}
          <div className="space-y-5">
            {/* Top Selling Products */}
            <section className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5" aria-label="Top linh kiện bán chạy">
              <h2 className="mt-0! mx-0! mb-4! text-base! font-bold! tracking-tight! text-zinc-950!">
                Top linh kiện bán chạy
              </h2>

              {data.topSellingProducts.length === 0 ? (
                <p className="text-sm text-zinc-500">Chưa có dữ liệu bán chạy trong khoảng thời gian này.</p>
              ) : (
                <div className="w-full overflow-x-auto">
                  <table className="w-full border-collapse text-left text-base">
                    <thead>
                      <tr className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                        <th className="whitespace-nowrap rounded-l-lg py-2.5 pl-3 pr-3">Linh kiện</th>
                        <th className="whitespace-nowrap px-2 py-2.5 text-right">Đã bán</th>
                        <th className="whitespace-nowrap px-2 py-2.5 text-right">Doanh số</th>
                        <th className="whitespace-nowrap rounded-r-lg py-2.5 pl-2 pr-3 text-right">Tồn kho</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {data.topSellingProducts.map((item) => (
                        <tr key={item.variantId} className="hover:bg-zinc-50/60">
                          <td className="py-3 pl-3 pr-3">
                            <p className="font-semibold text-zinc-900">
                              {formatTableProductName(item, topDuplicateNames)}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-2 py-3 text-right font-bold tabular-nums text-zinc-900">
                            {item.totalQuantitySold}
                          </td>
                          <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums text-zinc-800">
                            {formatPrice(item.totalRevenue)}
                          </td>
                          <td className="whitespace-nowrap py-3 pl-2 pr-3 text-right tabular-nums text-zinc-700">
                            {item.currentStock}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Low Stock Variants */}
            <section className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5" aria-label="Sản phẩm sắp hết hàng">
              <h2 className="mt-0! mx-0! mb-4! text-base! font-bold! tracking-tight! text-zinc-950!">
                Sản phẩm sắp hết hàng
              </h2>

              {data.lowStockVariants.length === 0 ? (
                <p className="text-sm text-emerald-700">Tất cả biến thể đang kinh doanh đều có tồn kho trên ngưỡng cảnh báo.</p>
              ) : (
                <div className="w-full overflow-x-auto">
                  <table className="w-full border-collapse text-left text-base">
                    <thead>
                      <tr className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                        <th className="whitespace-nowrap rounded-l-lg py-2.5 pl-3 pr-3">Linh kiện</th>
                        <th className="whitespace-nowrap px-2 py-2.5 text-right">Tồn kho</th>
                        <th className={`whitespace-nowrap px-2 py-2.5 text-right${isAdmin ? '' : ' rounded-r-lg pr-3'}`}>Giá bán</th>
                        {isAdmin && <th className="whitespace-nowrap rounded-r-lg py-2.5 pl-2 pr-3 text-right">Quản lý</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {data.lowStockVariants.map((item) => {
                        const outOfStock = item.stockQuantity <= 0;
                        return (
                          <tr key={item.variantId} className="hover:bg-zinc-50/60">
                            <td className="py-3 pl-3 pr-3">
                              <p className="font-semibold text-zinc-900">
                                {formatTableProductName(item, lowStockDuplicateNames)}
                              </p>
                            </td>
                            <td
                              className={`whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums ${
                                outOfStock ? 'text-red-700' : 'text-amber-700'
                              }`}
                            >
                              {outOfStock ? (
                                <>
                                  <span className="sr-only">Hết hàng </span>0
                                </>
                              ) : (
                                item.stockQuantity
                              )}
                            </td>
                            <td className={`whitespace-nowrap px-2 py-3 text-right tabular-nums text-zinc-800${isAdmin ? '' : ' pr-3'}`}>
                              {formatPrice(item.salePrice)}
                            </td>
                            {isAdmin && (
                              <td className="whitespace-nowrap py-3 pl-2 pr-3 text-right">
                                <Link
                                  to={`/admin/products/${item.productId}`}
                                  className="inline-block whitespace-nowrap rounded-lg border border-zinc-200 px-2.5 py-1 text-sm font-semibold text-zinc-800 transition hover:border-zinc-900"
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
