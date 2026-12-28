import { useState } from 'react';
import type { FormEvent } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Combobox } from '../components/Combobox';
import type { ComboboxOption } from '../components/Combobox';
import { DatePicker } from '../components/DatePicker';
import { InfoHint } from '../components/InfoHint';
import { SortableHeader } from '../components/SortableHeader';
import { useAuthContext } from '../hooks/useAuthContext';
import { getApiErrorMessage } from '../lib/apiFeedback';
import { showToast } from '../lib/toast';
import {
  fetchAdminReviews,
  updateReviewVisibility,
} from '../lib/reviews';
import type { AdminReviewFilters, AdminReviewItem, AdminReviewSort } from '../lib/reviews';

const whiteBtn = 'inline-flex h-[34px] items-center justify-center whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
const inputClass = 'h-[34px] w-full min-w-0 rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-normal leading-5 text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-900 disabled:cursor-not-allowed disabled:opacity-50';
const dateTriggerClass = 'inline-flex h-[34px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm leading-5 text-zinc-900 transition hover:border-zinc-400 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-900';
const filterLabel = 'flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-zinc-600';

const VISIBILITY_FILTER_OPTIONS: ComboboxOption[] = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'true', label: 'Đang hiển thị' },
  { value: 'false', label: 'Đã ẩn' },
];

const RATING_FILTER_OPTIONS: ComboboxOption[] = [
  { value: '', label: 'Tất cả số sao' },
  { value: '5', label: '5 sao' },
  { value: '4', label: '4 sao' },
  { value: '3', label: '3 sao' },
  { value: '2', label: '2 sao' },
  { value: '1', label: '1 sao' },
];

const DEFAULT_FILTERS: AdminReviewFilters = {
  visible: '',
  rating: '',
  keyword: '',
  fromDate: '',
  toDate: '',
  sort: 'createdAt,desc',
  page: 0,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toLocalDateIso(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function formatAdminReviewDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
}

function formatProductRatingSummary(avgRating: number, reviewCount: number): string {
  if (reviewCount <= 0) {
    return 'Chưa có đánh giá hiển thị';
  }
  const formattedAvg = Number(avgRating).toFixed(2).replace('.', ',');
  return `Trung bình ${formattedAvg} · ${reviewCount} đánh giá`;
}

function isLongComment(comment: string): boolean {
  return comment.length > 200 || comment.split(/\r?\n/).length > 4;
}

/** N1-37 / BF-08 / FR-OMS-03: Admin review moderation (list, filter, hide/show spam reviews). */
export function AdminReviews() {
  const { getToken, currentUserId } = useAuthContext();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<AdminReviewFilters>(DEFAULT_FILTERS);
  const [keywordInput, setKeywordInput] = useState('');
  const [localToday] = useState(() => toLocalDateIso(new Date()));
  const [updatingIds, setUpdatingIds] = useState<ReadonlySet<number>>(() => new Set());
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<number>>(() => new Set());

  const userScope = currentUserId ?? 'anon';

  const reviewsQuery = useQuery({
    queryKey: ['admin', 'reviews', userScope, filters],
    queryFn: ({ signal }) => fetchAdminReviews(getToken, filters, signal),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const visibilityMutation = useMutation({
    mutationFn: ({ reviewId, isVisible }: { reviewId: number; isVisible: boolean }) =>
      updateReviewVisibility(getToken, reviewId, isVisible),
    onMutate: ({ reviewId }) => {
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.add(reviewId);
        return next;
      });
    },
    onSuccess: (updated: AdminReviewItem) => {
      showToast({
        kind: 'success',
        text: updated.isVisible
          ? `Đã hiện lại đánh giá của ${updated.reviewerName} về ${updated.productName}.`
          : `Đã ẩn đánh giá của ${updated.reviewerName} về ${updated.productName}.`,
      });
      queryClient.invalidateQueries({ queryKey: ['admin', 'reviews'] });
      queryClient.invalidateQueries({ queryKey: ['catalog', 'product-reviews'] });
      queryClient.invalidateQueries({ queryKey: ['catalog', 'product-detail'] });
    },
    onError: (err) => {
      showToast({ kind: 'error', text: getApiErrorMessage(err) });
    },
    onSettled: (_data, _err, { reviewId }) => {
      setUpdatingIds((prev) => {
        if (!prev.has(reviewId)) return prev;
        const next = new Set(prev);
        next.delete(reviewId);
        return next;
      });
    },
  });

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setFilters(prev => ({ ...prev, keyword: keywordInput, page: 0 }));
  };

  const handleReset = () => {
    setKeywordInput('');
    setFilters(DEFAULT_FILTERS);
  };

  const handleSort = (nextSort: string) => {
    setFilters(prev => ({
      ...prev,
      sort: (nextSort || 'createdAt,desc') as AdminReviewSort,
      page: 0,
    }));
  };

  const toggleExpanded = (reviewId: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(reviewId)) {
        next.delete(reviewId);
      } else {
        next.add(reviewId);
      }
      return next;
    });
  };

  const data = reviewsQuery.data;
  const lastPage = Math.max(0, (data?.meta.totalPages ?? 1) - 1);
  const needsPageCorrection = Boolean(
    data && !reviewsQuery.isPlaceholderData && filters.page > lastPage,
  );
  if (needsPageCorrection && !reviewsQuery.isError) {
    setFilters(prev => ({ ...prev, page: lastPage }));
  }

  const activeSort = filters.sort ?? 'createdAt,desc';
  const fromDateValue = filters.fromDate ?? '';
  const toDateValue = filters.toDate ?? '';

  return (
    <section className="mx-auto w-full min-w-0 max-w-7xl space-y-5 text-left text-zinc-950">
      <header className="flex min-w-0 flex-wrap items-center gap-2">
        <h1 className="m-0! text-2xl! font-extrabold! tracking-tight! text-zinc-950!">
          Quản lý đánh giá
        </h1>
        <InfoHint
          label="Điểm trung bình sản phẩm"
          content="Điểm trung bình của sản phẩm chỉ tính các đánh giá đang hiển thị."
        />
      </header>

      <form
        onSubmit={handleSearch}
        className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-3.5"
      >
        <div className="grid grid-cols-1 items-end gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
          <label className={filterLabel}>
            Tìm kiếm
            <input
              type="search"
              value={keywordInput}
              onChange={(e) => setKeywordInput(e.target.value)}
              placeholder="Sản phẩm, mã đơn, khách hàng, nội dung"
              className={inputClass}
            />
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={whiteBtn}>
              Tìm kiếm
            </button>
            <button type="button" onClick={handleReset} className={whiteBtn}>
              Đặt lại
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Combobox
            label="Trạng thái"
            labelClassName="text-xs font-semibold text-zinc-600"
            value={filters.visible}
            onChange={(nextValue) =>
              setFilters(prev => ({ ...prev, visible: nextValue as AdminReviewFilters['visible'], page: 0 }))
            }
            options={VISIBILITY_FILTER_OPTIONS}
          />

          <Combobox
            label="Số sao"
            labelClassName="text-xs font-semibold text-zinc-600"
            value={filters.rating}
            onChange={(nextValue) =>
              setFilters(prev => ({ ...prev, rating: nextValue as AdminReviewFilters['rating'], page: 0 }))
            }
            options={RATING_FILTER_OPTIONS}
          />

          <DatePicker
            label="Từ ngày"
            value={fromDateValue}
            max={toDateValue || undefined}
            today={localToday}
            placeholder="Chọn ngày"
            popupStrategy="fixed"
            className="min-w-0 gap-1.5"
            triggerClassName={dateTriggerClass}
            onChange={(nextValue) =>
              setFilters(prev => ({ ...prev, fromDate: nextValue, page: 0 }))
            }
          />

          <DatePicker
            label="Đến ngày"
            value={toDateValue}
            min={fromDateValue || undefined}
            today={localToday}
            placeholder="Chọn ngày"
            popupStrategy="fixed"
            className="min-w-0 gap-1.5"
            triggerClassName={dateTriggerClass}
            onChange={(nextValue) =>
              setFilters(prev => ({ ...prev, toDate: nextValue, page: 0 }))
            }
          />
        </div>
      </form>

      {(reviewsQuery.isPending || (needsPageCorrection && !reviewsQuery.isError)) && (
        <p role="status" className="text-sm text-zinc-600">
          Đang tải danh sách đánh giá...
        </p>
      )}

      {reviewsQuery.isError && (
        <div
          role="alert"
          className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <p className="mt-0! mx-0! mb-3!">{getApiErrorMessage(reviewsQuery.error)}</p>
          <button
            type="button"
            className={whiteBtn}
            onClick={() => {
              void reviewsQuery.refetch();
            }}
          >
            Thử lại
          </button>
        </div>
      )}

      {data && !reviewsQuery.isError && !needsPageCorrection && (
        <div className="min-w-0 space-y-4">
          <p role="status" className="mt-0! mx-0! mb-3! text-xs font-medium tabular-nums text-zinc-500">
            {data.meta.totalElements} đánh giá{reviewsQuery.isFetching ? ' · Đang cập nhật...' : ''}
          </p>

          {data.items.length === 0 ? (
            <p className="rounded-2xl border border-zinc-200/80 bg-white p-6 text-center text-sm text-zinc-500">
              Không có đánh giá nào phù hợp với bộ lọc hiện tại.
            </p>
          ) : (
            <div className="min-w-0 overflow-x-auto rounded-2xl border border-zinc-200/80 bg-white">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">Danh sách đánh giá sản phẩm</caption>
                <thead className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold text-zinc-600">
                  <tr>
                    <th scope="col" className="whitespace-nowrap py-3 pl-4 pr-3 text-xs">Sản phẩm</th>
                    <th scope="col" className="whitespace-nowrap px-3 py-3 text-xs">Khách hàng</th>
                    <SortableHeader
                      label="Đánh giá"
                      field="rating"
                      currentSort={activeSort}
                      defaultDirection="desc"
                      align="left"
                      className="whitespace-nowrap px-3 py-3 text-xs"
                      onSort={handleSort}
                    />
                    <SortableHeader
                      label="Ngày"
                      field="createdAt"
                      currentSort={activeSort}
                      defaultDirection="desc"
                      allowClear={false}
                      align="left"
                      className="whitespace-nowrap px-3 py-3 text-xs"
                      onSort={handleSort}
                    />
                    <th scope="col" className="whitespace-nowrap py-3 pl-3 pr-4 text-xs">Hiển thị</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.items.map((item) => {
                    const isBusy = updatingIds.has(item.id);
                    const hasComment = Boolean(item.comment && item.comment.trim().length > 0);
                    const collapsible = hasComment && item.comment ? isLongComment(item.comment) : false;
                    const isExpanded = expandedIds.has(item.id);
                    const filledStars = Math.max(0, Math.min(5, item.rating));

                    return (
                      <tr
                        key={item.id}
                        className={item.isVisible ? 'bg-white hover:bg-zinc-50/60' : 'bg-zinc-50/70 hover:bg-zinc-100/60'}
                      >
                        <td className="min-w-[10.5rem] max-w-[13.5rem] py-3 pl-4 pr-3 align-top">
                          <Link
                            to={`/products/${item.productSlug}`}
                            className="block break-words text-sm font-medium text-zinc-900 hover:underline"
                          >
                            {item.productName}
                          </Link>
                          <div className="mt-1 text-xs tabular-nums text-zinc-500">
                            {formatProductRatingSummary(item.productAvgRating, item.productReviewCount)}
                          </div>
                        </td>

                        <td className="min-w-[10.5rem] max-w-[13.5rem] px-3 py-3 align-top">
                          <div className="break-words text-sm font-medium text-zinc-900">
                            {item.reviewerName}
                          </div>
                          <div className="mt-0.5 break-words [overflow-wrap:anywhere] text-xs text-zinc-500">
                            {item.reviewerEmail}
                          </div>
                          <div className="mt-1 whitespace-nowrap text-xs tabular-nums text-zinc-700">
                            {item.orderCode}
                          </div>
                          {!item.isVerifiedPurchase && (
                            <div className="mt-1 text-xs font-medium text-amber-700">
                              Chưa xác minh mua hàng
                            </div>
                          )}
                        </td>

                        <td className="min-w-[14rem] px-3 py-3 align-top">
                          <div
                            role="img"
                            aria-label={`${item.rating} trên 5 sao`}
                            className="text-sm leading-none tracking-tight text-amber-600"
                          >
                            {'★'.repeat(filledStars)}
                            <span className="text-zinc-300">{'★'.repeat(5 - filledStars)}</span>
                          </div>
                          {hasComment && item.comment ? (
                            <>
                              <p
                                className={`mt-1 break-words [overflow-wrap:anywhere] whitespace-pre-line text-sm text-zinc-700${
                                  collapsible && !isExpanded ? ' line-clamp-3' : ''
                                }`}
                              >
                                {item.comment}
                              </p>
                              {collapsible && (
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  onClick={() => toggleExpanded(item.id)}
                                  className="mt-1 text-xs font-semibold text-zinc-600 transition hover:text-zinc-950 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                                >
                                  {isExpanded ? 'Thu gọn' : 'Xem thêm'}
                                </button>
                              )}
                            </>
                          ) : (
                            <p className="mt-1 text-sm text-zinc-400">Không có nhận xét</p>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-3 py-3 align-top text-xs tabular-nums text-zinc-600">
                          {formatAdminReviewDate(item.createdAt)}
                        </td>

                        <td className="whitespace-nowrap py-3 pl-3 pr-4 align-top">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={item.isVisible}
                            aria-label={`Hiển thị đánh giá của ${item.reviewerName} về ${item.productName}`}
                            disabled={isBusy}
                            onClick={() => visibilityMutation.mutate({ reviewId: item.id, isVisible: !item.isVisible })}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 ${
                              item.isVisible ? 'bg-zinc-950' : 'bg-zinc-300'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                                item.isVisible ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {data.meta.totalPages > 1 && (
            <nav
              aria-label="Phân trang đánh giá quản trị"
              className="flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-600"
            >
              <button
                type="button"
                className={whiteBtn}
                disabled={filters.page <= 0 || reviewsQuery.isFetching}
                onClick={() => setFilters(prev => ({ ...prev, page: Math.max(0, prev.page - 1) }))}
              >
                Trang trước
              </button>
              <span className="tabular-nums">
                Trang {filters.page + 1} / {data.meta.totalPages}
              </span>
              <button
                type="button"
                className={whiteBtn}
                disabled={filters.page + 1 >= data.meta.totalPages || reviewsQuery.isFetching}
                onClick={() => setFilters(prev => ({ ...prev, page: prev.page + 1 }))}
              >
                Trang sau
              </button>
            </nav>
          )}
        </div>
      )}
    </section>
  );
}
