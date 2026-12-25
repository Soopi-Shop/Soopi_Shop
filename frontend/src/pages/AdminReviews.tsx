import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';
import { getApiErrorMessage } from '../lib/apiFeedback';
import {
  fetchAdminReviews,
  formatReviewDate,
  updateReviewVisibility,
} from '../lib/reviews';
import type { AdminReviewFilters, AdminReviewItem } from '../lib/reviews';

const control = 'rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm text-zinc-900 transition hover:border-zinc-400 disabled:opacity-50';

const DEFAULT_FILTERS: AdminReviewFilters = {
  visible: '',
  rating: '',
  keyword: '',
  page: 0,
};

/** N1-37 / BF-08 / FR-OMS-03: Admin review moderation (list, filter, hide/show spam reviews). */
export function AdminReviews() {
  const { getToken, currentUserId } = useAuthContext();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<AdminReviewFilters>(DEFAULT_FILTERS);
  const [keywordInput, setKeywordInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  const userScope = currentUserId ?? 'anon';

  const reviewsQuery = useQuery({
    queryKey: ['admin', 'reviews', userScope, filters],
    queryFn: ({ signal }) => fetchAdminReviews(getToken, filters, signal),
    retry: false,
  });

  const visibilityMutation = useMutation({
    mutationFn: ({ reviewId, isVisible }: { reviewId: number; isVisible: boolean }) =>
      updateReviewVisibility(getToken, reviewId, isVisible),
    onMutate: ({ reviewId }) => {
      setUpdatingId(reviewId);
      setNotice(null);
      setActionError(null);
    },
    onSuccess: (updated: AdminReviewItem) => {
      setNotice(
        updated.isVisible
          ? `Đã hiển thị lại đánh giá #${updated.id} cho sản phẩm "${updated.productName}".`
          : `Đã ẩn đánh giá #${updated.id} khỏi trang sản phẩm "${updated.productName}".`,
      );
      queryClient.invalidateQueries({ queryKey: ['admin', 'reviews'] });
      queryClient.invalidateQueries({ queryKey: ['catalog', 'product-reviews'] });
      queryClient.invalidateQueries({ queryKey: ['catalog', 'product-detail'] });
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err));
    },
    onSettled: () => {
      setUpdatingId(null);
    },
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setFilters(prev => ({ ...prev, keyword: keywordInput, page: 0 }));
  };

  const handleReset = () => {
    setKeywordInput('');
    setFilters(DEFAULT_FILTERS);
    setNotice(null);
    setActionError(null);
  };

  const data = reviewsQuery.data;
  const lastPage = Math.max(0, (data?.meta.totalPages ?? 1) - 1);
  if (data && filters.page > lastPage && !reviewsQuery.isError) {
    setFilters(prev => ({ ...prev, page: lastPage }));
  }

  return (
    <section className="mx-auto max-w-7xl space-y-5 text-left text-zinc-950">
      <header className="space-y-1">
        <h1 className="m-0! text-2xl! font-extrabold! tracking-tight! text-zinc-950!">Kiểm duyệt đánh giá sản phẩm</h1>
        <p className="text-sm text-zinc-500">
          Quản lý đánh giá từ khách hàng đã mua hàng, ẩn/hiện nội dung vi phạm hoặc spam. Điểm sao trung bình sản phẩm tự động cập nhật theo các đánh giá đang hiển thị.
        </p>
      </header>

      <form onSubmit={handleSearch} className="flex flex-wrap items-end gap-3 rounded-2xl border border-zinc-200/80 bg-white p-4">
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-700">
          Trạng thái
          <select
            aria-label="Lọc theo trạng thái hiển thị"
            value={filters.visible}
            onChange={(e) => setFilters(prev => ({ ...prev, visible: e.target.value as AdminReviewFilters['visible'], page: 0 }))}
            className={control}
          >
            <option value="">Tất cả trạng thái</option>
            <option value="true">Đang hiển thị</option>
            <option value="false">Đã ẩn</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-gray-700">
          Số sao
          <select
            aria-label="Lọc theo số sao"
            value={filters.rating}
            onChange={(e) => setFilters(prev => ({ ...prev, rating: e.target.value as AdminReviewFilters['rating'], page: 0 }))}
            className={control}
          >
            <option value="">Tất cả số sao</option>
            <option value="5">5 sao</option>
            <option value="4">4 sao</option>
            <option value="3">3 sao</option>
            <option value="2">2 sao</option>
            <option value="1">1 sao</option>
          </select>
        </label>

        <label className="flex min-w-60 flex-1 flex-col gap-1 text-xs font-medium text-gray-700">
          Tìm kiếm
          <input
            type="search"
            value={keywordInput}
            onChange={(e) => setKeywordInput(e.target.value)}
            placeholder="Tên sản phẩm, mã đơn, người đánh giá, nội dung..."
            className={control}
          />
        </label>

        <div className="flex gap-2">
          <button
            type="submit"
            className="rounded border border-gray-900 bg-gray-900 px-3 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            Lọc
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="rounded border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
          >
            Đặt lại
          </button>
        </div>
      </form>

      {notice && (
        <div role="status" className="rounded border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          {notice}
        </div>
      )}

      {actionError && (
        <div role="alert" className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {reviewsQuery.isPending && (
        <div role="status" className="rounded border border-gray-200 bg-white p-6 text-sm text-gray-600">
          Đang tải danh sách đánh giá...
        </div>
      )}

      {reviewsQuery.isError && (
        <div role="alert" className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {getApiErrorMessage(reviewsQuery.error)}
        </div>
      )}

      {data && data.items.length === 0 && (
        <div className="rounded border border-gray-200 bg-white p-6 text-sm text-gray-600">
          Không có đánh giá nào phù hợp với bộ lọc hiện tại.
        </div>
      )}

      {data && data.items.length > 0 && (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-2xl border border-zinc-200/80 bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50/80 text-[11.5px] font-semibold uppercase tracking-wide text-zinc-500">
                <tr>
                  <th scope="col" className="px-4 py-3">Sản phẩm</th>
                  <th scope="col" className="px-4 py-3">Khách hàng &amp; Đơn hàng</th>
                  <th scope="col" className="px-4 py-3">Đánh giá</th>
                  <th scope="col" className="px-4 py-3">Trạng thái</th>
                  <th scope="col" className="px-4 py-3">Ngày tạo</th>
                  <th scope="col" className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {data.items.map((item) => {
                  const isBusy = updatingId === item.id;
                  return (
                    <tr key={item.id} className={item.isVisible ? 'bg-white' : 'bg-gray-50/70'}>
                      <td className="max-w-xs px-4 py-3 align-top">
                        <Link
                          to={`/products/${item.productSlug}`}
                          className="font-medium text-blue-700 hover:underline"
                        >
                          {item.productName}
                        </Link>
                        <div className="mt-1 text-xs text-gray-500">
                          Điểm SP: ★ {Number(item.productAvgRating).toFixed(2)} ({item.productReviewCount} hiển thị)
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="font-medium text-gray-900">{item.reviewerName}</div>
                        <div className="text-xs text-gray-500">{item.reviewerEmail}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-mono text-gray-700">{item.orderCode}</span>
                          {item.isVerifiedPurchase && (
                            <span className="rounded bg-green-50 px-1.5 py-0.5 font-medium text-green-700">
                              Đã mua hàng
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-md px-4 py-3 align-top">
                        <div className="font-medium text-amber-600" aria-label={`${item.rating} trên 5 sao`}>
                          {'★'.repeat(item.rating)}
                          <span className="text-gray-300">{'★'.repeat(Math.max(0, 5 - item.rating))}</span>
                          <span className="ml-1.5 text-xs text-gray-600">({item.rating}/5)</span>
                        </div>
                        <p className="mt-1 whitespace-pre-line text-gray-700">
                          {item.comment || <span className="italic text-gray-400">Không có nhận xét</span>}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        {item.isVisible ? (
                          <span className="inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                            Đang hiển thị
                          </span>
                        ) : (
                          <span className="inline-block rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-semibold text-zinc-600">
                            Đã ẩn
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top text-xs text-gray-600">
                        {formatReviewDate(item.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top text-right">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => visibilityMutation.mutate({ reviewId: item.id, isVisible: !item.isVisible })}
                          className={`rounded border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
                            item.isVisible
                              ? 'border-red-300 bg-white text-red-700 hover:bg-red-50'
                              : 'border-green-300 bg-white text-green-700 hover:bg-green-50'
                          }`}
                        >
                          {isBusy ? 'Đang lưu...' : item.isVisible ? 'Ẩn đánh giá' : 'Hiển thị lại'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {data.meta.totalPages > 1 && (
            <nav aria-label="Phân trang đánh giá quản trị" className="flex items-center justify-between text-sm">
              <button
                type="button"
                disabled={filters.page <= 0}
                onClick={() => setFilters(prev => ({ ...prev, page: Math.max(0, prev.page - 1) }))}
                className="rounded border border-gray-300 bg-white px-3 py-1.5 text-gray-900 disabled:opacity-50"
              >
                Trang trước
              </button>
              <span className="text-gray-600">
                Trang {filters.page + 1} / {data.meta.totalPages} ({data.meta.totalElements} đánh giá)
              </span>
              <button
                type="button"
                disabled={filters.page + 1 >= data.meta.totalPages}
                onClick={() => setFilters(prev => ({ ...prev, page: prev.page + 1 }))}
                className="rounded border border-gray-300 bg-white px-3 py-1.5 text-gray-900 disabled:opacity-50"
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
