import { Link } from 'react-router-dom';
import { AddToCartButton } from './AddToCartButton';
import { toggleCompareItem, useCompare } from '../lib/compareStore';
import { formatCategoryName, resolveProductImage } from '../lib/catalogMedia';
import { formatPrice } from '../lib/productSearch';
import type { ProductSummary } from '../lib/productSearch';

export function BralderProductCard({
  product,
  showSold = false,
}: {
  product: ProductSummary;
  showSold?: boolean;
}) {
  const discounted = product.minListPrice > product.minSalePrice;
  const discountPercent =
    discounted && product.minListPrice > 0
      ? Math.round(((product.minListPrice - product.minSalePrice) / product.minListPrice) * 100)
      : 0;
  const detailPath = `/products/${product.slug}`;
  const { items: compareItems } = useCompare();
  const inCompare = compareItems.some((item) => item.id === product.id);
  const imageSrc = resolveProductImage(
    product.primaryImageUrl,
    `${product.categoryName} ${product.name}`,
  );
  const soldCount = product.soldCount ?? 0;

  const handleToggleCompare = () => {
    toggleCompareItem({
      id: product.id,
      name: product.name,
      slug: product.slug,
      categoryId: product.categoryId,
      categoryName: product.categoryName,
      brandName: product.brandName,
      primaryImageUrl: product.primaryImageUrl,
      minSalePrice: product.minSalePrice,
      inStock: product.inStock,
      accessoryType: product.accessoryType ?? null,
    });
  };

  return (
    <li className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white p-3 transition duration-200 hover:-translate-y-0.5 hover:border-red-500 hover:shadow-xl">
      <Link
        to={detailPath}
        className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-zinc-100"
      >
        <img
          src={imageSrc}
          alt={product.name}
          loading="lazy"
          className="h-full w-full object-contain transition duration-300 group-hover:scale-105"
        />
        {discountPercent > 0 && (
          <span className="font-mono-tech absolute left-2 top-2 rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white shadow">
            -{discountPercent}%
          </span>
        )}
        {showSold && soldCount > 0 && (
          <span className="absolute right-2 top-2 rounded-md bg-zinc-950/85 px-2 py-0.5 text-[10px] font-bold text-amber-300 backdrop-blur">
            Đã bán {soldCount}
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col gap-1.5 pt-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          {product.brandName} · {formatCategoryName(product.categoryName)}
        </p>

        <h2 className="m-0! line-clamp-2 text-sm! font-semibold! leading-snug! tracking-normal! text-zinc-950!">
          <Link to={detailPath} className="transition group-hover:text-red-600 hover:underline">
            {product.name}
          </Link>
        </h2>

        {product.reviewCount > 0 && (
          <p
            className="text-xs font-medium text-zinc-700 tabular-nums"
            aria-label={`${product.avgRating} trên 5 sao, ${product.reviewCount} đánh giá`}
          >
            {`★ ${Number(product.avgRating).toFixed(1)} (${product.reviewCount})`}
          </p>
        )}

        <div className="mt-auto pt-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <p className="text-base font-extrabold text-red-600 tabular-nums">
              {formatPrice(product.minSalePrice)}
            </p>
            {discounted && (
              <p className="text-xs text-zinc-400 line-through tabular-nums">
                {formatPrice(product.minListPrice)}
              </p>
            )}
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2">
            <p
              className={`inline-flex items-center gap-1 text-xs font-semibold ${
                product.inStock ? 'text-emerald-700' : 'text-zinc-400'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  product.inStock ? 'bg-emerald-500' : 'bg-zinc-400'
                }`}
                aria-hidden="true"
              />
              {product.inStock ? 'Còn hàng' : 'Hết hàng'}
            </p>
            <button
              type="button"
              onClick={handleToggleCompare}
              aria-pressed={inCompare}
              className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                inCompare
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-900 hover:text-zinc-950'
              }`}
            >
              {inCompare ? '✓ Đang so sánh' : '+ So sánh'}
            </button>
          </div>

          <AddToCartButton productId={product.id} inStock={product.inStock} />
        </div>
      </div>
    </li>
  );
}
