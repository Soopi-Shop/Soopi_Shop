import { Link, useLocation } from 'react-router-dom';
import {
  MAX_COMPARE_ITEMS,
  MIN_COMPARE_ITEMS,
  clearCompareItems,
  dismissCompareError,
  removeCompareItem,
  useCompare,
} from '../lib/compareStore';
import { formatCategoryName, resolveProductImage } from '../lib/catalogMedia';

export function CompareBar() {
  const { items, error } = useCompare();
  const { pathname } = useLocation();

  // Hide the floating bar on /compare when there's no error to avoid duplicating the table header.
  if (items.length === 0 && !error) return null;
  if (pathname === '/compare' && !error) return null;

  const compareUrl = `/compare?ids=${items.map(i => i.id).join(',')}`;
  const canCompare = items.length >= MIN_COMPARE_ITEMS;

  return (
    <aside
      aria-label="Thanh so sánh sản phẩm"
      className="sticky bottom-0 z-30 border-t border-zinc-200 bg-white/95 p-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur"
    >
      <div className="mx-auto max-w-7xl space-y-2">
        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={dismissCompareError}
              aria-label="Đóng thông báo lỗi so sánh"
              className="rounded px-2 py-0.5 text-xs font-semibold hover:bg-red-100"
            >
              Đóng
            </button>
          </div>
        )}

        {items.length > 0 && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
              {items.map(item => (
                <div
                  key={item.id}
                  className="flex shrink-0 items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-sm"
                >
                  {item.primaryImageUrl && (
                    <img
                      src={resolveProductImage(item.primaryImageUrl, `${item.categoryName} ${item.name}`)}
                      alt=""
                      className="h-8 w-8 rounded object-contain bg-white"
                    />
                  )}
                  <span className="max-w-[140px] truncate font-medium text-gray-900">{item.name}</span>
                  <button
                    type="button"
                    onClick={() => removeCompareItem(item.id)}
                    aria-label={`Xóa ${item.name} khỏi so sánh`}
                    className="rounded px-1.5 py-0.5 text-gray-500 hover:bg-gray-200 hover:text-gray-900"
                  >
                    ×
                  </button>
                </div>
              ))}
              {items.length < MIN_COMPARE_ITEMS && (
                <span className="shrink-0 text-xs text-gray-500">
                  Chọn thêm ít nhất {MIN_COMPARE_ITEMS - items.length} sản phẩm cùng danh mục ({formatCategoryName(items[0].categoryName)})
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={clearCompareItems}
                className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
              >
                Xóa tất cả
              </button>
              {canCompare ? (
                <Link
                  to={compareUrl}
                  className="rounded bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  So sánh ngay ({items.length}/{MAX_COMPARE_ITEMS})
                </Link>
              ) : (
                <span className="rounded bg-gray-200 px-4 py-1.5 text-sm font-semibold text-gray-500">
                  So sánh ({items.length}/{MAX_COMPARE_ITEMS})
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
