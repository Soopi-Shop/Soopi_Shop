import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { getApiErrorMessage } from '../lib/apiFeedback';
import { toggleCompareItem, useCompare } from '../lib/compareStore';
import { fetchProductDetail, fetchProductReviews, formatPrice } from '../lib/productSearch';
import type { ImageItem, ProductDetailItem, SpecificationItem, VariantItem } from '../lib/productSearch';

const CONDITION_LABELS: Record<string, string> = {
  NEW_FULLBOX: 'Mới Fullbox',
  TRAY: 'Tray / Nobox',
};

function stockLabel(variant: VariantItem) {
  if (variant.stockQuantity <= 0) {
    return { text: 'Hết hàng', className: 'text-red-700 font-medium' };
  }
  if (variant.stockQuantity <= variant.lowStockThreshold) {
    return { text: `Sắp hết hàng (còn ${variant.stockQuantity} sản phẩm)`, className: 'text-amber-700 font-medium' };
  }
  return { text: `Còn hàng (${variant.stockQuantity} sản phẩm)`, className: 'text-green-700 font-medium' };
}

function ProductGallery({ images, productName }: { images: ImageItem[]; productName: string }) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const safeIndex = selectedIndex < images.length ? selectedIndex : 0;
  const activeImage = images[safeIndex];

  return (
    <div className="space-y-3">
      <div className="flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
        {activeImage ? (
          <img
            src={activeImage.imageUrl}
            alt={productName}
            className="h-full w-full object-contain"
          />
        ) : (
          <span className="text-sm text-gray-400">Chưa có hình ảnh</span>
        )}
      </div>
      {images.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Bộ sưu tập ảnh sản phẩm">
          {images.map((img, idx) => (
            <li key={img.id} className="shrink-0">
              <button
                type="button"
                onClick={() => setSelectedIndex(idx)}
                aria-label={`Xem ảnh ${idx + 1}`}
                aria-pressed={idx === safeIndex}
                className={`h-16 w-16 overflow-hidden rounded border-2 bg-gray-50 ${
                  idx === safeIndex ? 'border-blue-600' : 'border-gray-200 hover:border-gray-400'
                }`}
              >
                <img src={img.imageUrl} alt={`${productName} - ${idx + 1}`} loading="lazy" className="h-full w-full object-contain" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SpecificationsTable({
  specifications,
  selectedVariantId,
}: {
  specifications: SpecificationItem[];
  selectedVariantId: number | null;
}) {
  const deduped = new Map<number, SpecificationItem>();
  for (const spec of specifications) {
    if (spec.variantId === null) {
      if (!deduped.has(spec.specAttributeId)) {
        deduped.set(spec.specAttributeId, spec);
      }
    } else if (spec.variantId === selectedVariantId) {
      deduped.set(spec.specAttributeId, spec);
    }
  }
  const visibleSpecs = Array.from(deduped.values());

  if (visibleSpecs.length === 0) {
    return <p className="text-sm text-gray-500">Chưa có thông số kỹ thuật.</p>;
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="w-full border-collapse text-left text-sm">
        <tbody>
          {visibleSpecs.map((spec, idx) => (
            <tr key={spec.id} className={idx % 2 === 0 ? 'bg-gray-50' : 'bg-white'}>
              <th scope="row" className="w-2/5 px-4 py-2.5 font-medium text-gray-700">
                {spec.attributeName}
              </th>
              <td className="px-4 py-2.5 text-gray-900">
                {spec.unit && !spec.valueText.includes(spec.unit)
                  ? `${spec.valueText} ${spec.unit}`
                  : spec.valueText}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReviewsSection({ productIdOrSlug }: { productIdOrSlug: string }) {
  const [page, setPage] = useState(0);
  const reviewsQuery = useQuery({
    queryKey: ['catalog', 'product-reviews', productIdOrSlug, page],
    queryFn: ({ signal }) => fetchProductReviews(productIdOrSlug, page, 5, signal),
    retry: false,
  });

  if (reviewsQuery.isPending) {
    return <p className="text-sm text-gray-500">Đang tải đánh giá...</p>;
  }
  if (reviewsQuery.isError) {
    return <p className="text-sm text-red-700">{getApiErrorMessage(reviewsQuery.error)}</p>;
  }

  const data = reviewsQuery.data;
  if (!data || data.items.length === 0) {
    return <p className="text-sm text-gray-500">Chưa có đánh giá nào cho sản phẩm này.</p>;
  }

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
        {data.items.map(review => (
          <li key={review.id} className="space-y-1.5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-gray-900">{review.reviewerName}</span>
                {review.verifiedPurchase && (
                  <span className="rounded bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                    Đã mua hàng
                  </span>
                )}
              </div>
              <time className="text-xs text-gray-500" dateTime={review.createdAt}>
                {new Date(review.createdAt).toLocaleDateString('vi-VN')}
              </time>
            </div>
            <p className="text-sm font-medium text-amber-600" aria-label={`${review.rating} trên 5 sao`}>
              {'★'.repeat(review.rating)}
              <span className="text-gray-300">{'★'.repeat(Math.max(0, 5 - review.rating))}</span>
            </p>
            {review.comment && <p className="text-sm text-gray-700">{review.comment}</p>}
          </li>
        ))}
      </ul>

      {data.meta.totalPages > 1 && (
        <nav aria-label="Phân trang đánh giá" className="flex items-center justify-between">
          <button
            type="button"
            disabled={page <= 0}
            onClick={() => setPage(p => Math.max(0, p - 1))}
            className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 disabled:opacity-50"
          >
            Trang trước
          </button>
          <span className="text-sm text-gray-600">
            Trang {page + 1} / {data.meta.totalPages}
          </span>
          <button
            type="button"
            disabled={page + 1 >= data.meta.totalPages}
            onClick={() => setPage(p => p + 1)}
            className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 disabled:opacity-50"
          >
            Trang sau
          </button>
        </nav>
      )}
    </div>
  );
}

function ProductDetailContent({ product }: { product: ProductDetailItem }) {
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(
    () => product.variants.find(v => v.stockQuantity > 0)?.id ?? product.variants[0]?.id ?? null,
  );
  const selectedVariant =
    product.variants.find(v => v.id === selectedVariantId)
    ?? product.variants.find(v => v.stockQuantity > 0)
    ?? product.variants[0]
    ?? null;

  const displayImages = selectedVariant
    ? [
        ...product.images.filter(img => img.variantId === selectedVariant.id),
        ...product.images.filter(img => img.variantId === null),
      ]
    : product.images.filter(img => img.variantId === null);

  const discounted = selectedVariant ? selectedVariant.listPrice > selectedVariant.salePrice : false;
  const discountPercent =
    discounted && selectedVariant && selectedVariant.listPrice > 0
      ? Math.round(((selectedVariant.listPrice - selectedVariant.salePrice) / selectedVariant.listPrice) * 100)
      : 0;
  const stock = selectedVariant ? stockLabel(selectedVariant) : null;
  const { items: compareItems } = useCompare();
  const inCompare = compareItems.some(item => item.id === product.id);
  const primaryImg = product.images.find(img => img.primaryImage)?.imageUrl ?? product.images[0]?.imageUrl ?? null;
  const minSalePrice = product.variants[0]?.salePrice ?? 0;
  const inStock = product.variants.some(v => v.stockQuantity > 0);
  const handleToggleCompare = () => {
    toggleCompareItem({
      id: product.id,
      name: product.name,
      slug: product.slug,
      categoryId: product.categoryId,
      categoryName: product.categoryName,
      brandName: product.brandName,
      primaryImageUrl: primaryImg,
      minSalePrice,
      inStock,
    });
  };

  return (
    <article className="mx-auto max-w-7xl space-y-8 rounded-lg bg-white p-4 text-left text-gray-900 md:p-6">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm text-gray-500">
        <Link to="/products" className="hover:text-blue-700 hover:underline">Sản phẩm</Link>
        <span aria-hidden="true">/</span>
        <Link to={`/products?categoryId=${product.categoryId}`} className="hover:text-blue-700 hover:underline">
          {product.categoryName}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-gray-900">{product.name}</span>
      </nav>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <ProductGallery key={selectedVariant?.id ?? 'default'} images={displayImages} productName={product.name} />

        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              {product.brandName} · {product.categoryName}
            </p>
            <h1 className="m-0! text-2xl! font-bold! tracking-normal! text-gray-900! md:text-3xl!">
              {product.name}
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-sm text-gray-600">
              {product.reviewCount > 0 ? (
                <span aria-label={`${product.avgRating} trên 5 sao, ${product.reviewCount} đánh giá`}>
                  ★ {Number(product.avgRating).toFixed(1)} ({product.reviewCount} đánh giá)
                </span>
              ) : (
                <span>Chưa có đánh giá</span>
              )}
              <span>Bảo hành: {product.warrantyMonths} tháng</span>
              <span>Tình trạng: {CONDITION_LABELS[product.conditionType] ?? product.conditionType}</span>
              <button
                type="button"
                onClick={handleToggleCompare}
                aria-pressed={inCompare}
                className={`rounded border px-3 py-1 text-xs font-semibold transition ${
                  inCompare
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-50'
                }`}
              >
                {inCompare ? '✓ Đang so sánh' : '+ So sánh sản phẩm'}
              </button>
            </div>
          </div>

          {selectedVariant ? (
            <div className="space-y-4 rounded-lg border border-gray-200 bg-gray-50 p-4">
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="text-2xl font-bold text-red-700 md:text-3xl">
                  {formatPrice(selectedVariant.salePrice)}
                </span>
                {discounted && (
                  <>
                    <span className="text-base text-gray-500 line-through">
                      {formatPrice(selectedVariant.listPrice)}
                    </span>
                    {discountPercent > 0 && (
                      <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
                        -{discountPercent}%
                      </span>
                    )}
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-gray-600">
                  SKU: <strong className="font-mono text-gray-900">{selectedVariant.sku}</strong>
                </span>
                {stock && <span className={stock.className}>{stock.text}</span>}
              </div>
            </div>
          ) : (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              Sản phẩm hiện chưa có biến thể đang bán.
            </p>
          )}

          {product.variants.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-gray-900">Chọn phiên bản (SKU)</legend>
              <div className="flex flex-wrap gap-2">
                {product.variants.map(variant => {
                  const isSelected = variant.id === selectedVariant?.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => setSelectedVariantId(variant.id)}
                      aria-pressed={isSelected}
                      className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                        isSelected
                          ? 'border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-600'
                          : 'border-gray-300 bg-white text-gray-900 hover:border-gray-400'
                      }`}
                    >
                      <div className="font-medium">{variant.variantName}</div>
                      <div className="text-xs text-gray-500">
                        {formatPrice(variant.salePrice)} · {variant.stockQuantity > 0 ? `Còn ${variant.stockQuantity}` : 'Hết hàng'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}

          {product.description && (
            <div className="space-y-2 pt-2">
              <h2 className="m-0! text-lg! font-semibold! text-gray-900!">Mô tả sản phẩm</h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-gray-700">{product.description}</p>
            </div>
          )}
        </div>
      </div>

      <section className="space-y-3" aria-labelledby="specs-heading">
        <h2 id="specs-heading" className="m-0! text-xl! font-bold! text-gray-900!">
          Thông số kỹ thuật
        </h2>
        <SpecificationsTable
          specifications={product.specifications}
          selectedVariantId={selectedVariant?.id ?? null}
        />
      </section>

      <section className="space-y-3" aria-labelledby="reviews-heading">
        <h2 id="reviews-heading" className="m-0! text-xl! font-bold! text-gray-900!">
          Đánh giá từ khách hàng ({product.reviewCount})
        </h2>
        <ReviewsSection productIdOrSlug={product.slug} />
      </section>
    </article>
  );
}

/** N1-31 / BF-02: Product detail page with image gallery, SKU selector, stock, specs table, and reviews. */
export function ProductDetail() {
  const { idOrSlug } = useParams<{ idOrSlug: string }>();
  const detailQuery = useQuery({
    queryKey: ['catalog', 'product-detail', idOrSlug],
    queryFn: ({ signal }) => fetchProductDetail(idOrSlug as string, signal),
    enabled: Boolean(idOrSlug),
    retry: false,
  });

  if (detailQuery.isPending) {
    return (
      <div className="mx-auto max-w-7xl rounded-lg bg-white p-6 text-gray-600" role="status">
        Đang tải thông tin sản phẩm...
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="mx-auto max-w-7xl space-y-3 rounded-lg bg-white p-6 text-red-700" role="alert">
        <p>{detailQuery.isError ? getApiErrorMessage(detailQuery.error) : 'Không tìm thấy sản phẩm.'}</p>
        <Link to="/products" className="inline-block rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900">
          Quay lại danh sách sản phẩm
        </Link>
      </div>
    );
  }

  return <ProductDetailContent key={detailQuery.data.id} product={detailQuery.data} />;
}
