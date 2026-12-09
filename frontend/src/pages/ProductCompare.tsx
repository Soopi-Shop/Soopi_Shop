import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { getApiErrorMessage } from '../lib/apiFeedback';
import { addToCart } from '../lib/cartStore';
import {
  MAX_COMPARE_ITEMS,
  MIN_COMPARE_ITEMS,
  clearCompareItems,
  removeCompareItem,
  useCompare,
} from '../lib/compareStore';
import { fetchCompareProducts, formatPrice } from '../lib/productSearch';
import type { CompareProductItem, SpecificationItem, VariantItem } from '../lib/productSearch';

const CONDITION_LABELS: Record<string, string> = {
  NEW_FULLBOX: 'Mới Fullbox',
  TRAY: 'Tray / Nobox',
};

interface ParsedUrlIds {
  valid: boolean;
  ids: number[];
  errorMessage?: string;
}

function parseUrlIds(params: URLSearchParams): ParsedUrlIds | null {
  const hasIds = params.has('ids');
  const hasProductIds = params.has('productIds');
  if (!hasIds && !hasProductIds) return null;

  const rawList = hasIds ? params.getAll('ids') : params.getAll('productIds');
  const tokens = rawList.flatMap(entry => entry.split(','));
  if (tokens.length === 0 || tokens.some(t => !/^\d+$/.test(t.trim()))) {
    return { valid: false, ids: [], errorMessage: 'Tham số danh sách sản phẩm so sánh không hợp lệ.' };
  }

  const seen = new Set<number>();
  for (const token of tokens) {
    const num = Number(token.trim());
    if (!Number.isSafeInteger(num) || num <= 0) {
      return { valid: false, ids: [], errorMessage: 'Mã sản phẩm so sánh phải là số nguyên dương.' };
    }
    seen.add(num);
  }

  const ids = Array.from(seen);
  if (ids.length > MAX_COMPARE_ITEMS) {
    return {
      valid: false,
      ids,
      errorMessage: `Chỉ có thể so sánh tối đa ${MAX_COMPARE_ITEMS} sản phẩm cùng lúc.`,
    };
  }
  return { valid: true, ids };
}

function defaultVariant(product: CompareProductItem): VariantItem | null {
  return product.variants.find(v => v.stockQuantity > 0) ?? product.variants[0] ?? null;
}

function resolveSpecValue(
  specs: SpecificationItem[],
  attributeId: number,
  selectedVariantId: number | null,
): string {
  let productLevel: SpecificationItem | undefined;
  let variantLevel: SpecificationItem | undefined;
  for (const spec of specs) {
    if (spec.specAttributeId !== attributeId) continue;
    if (spec.variantId === null) productLevel = spec;
    else if (spec.variantId === selectedVariantId) variantLevel = spec;
  }
  const chosen = variantLevel ?? productLevel;
  if (!chosen) return '—';
  return chosen.unit && !chosen.valueText.includes(chosen.unit)
    ? `${chosen.valueText} ${chosen.unit}`
    : chosen.valueText;
}

function normalizeSpecForDiff(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function stockBadge(variant: VariantItem | null) {
  if (!variant || variant.stockQuantity <= 0) {
    return { text: 'Hết hàng', className: 'text-red-700 font-medium' };
  }
  if (variant.stockQuantity <= variant.lowStockThreshold) {
    return { text: `Sắp hết (còn ${variant.stockQuantity})`, className: 'text-amber-700 font-medium' };
  }
  return { text: `Còn hàng (${variant.stockQuantity})`, className: 'text-green-700 font-medium' };
}

/** N1-33 / FR-CAT-04: Side-by-side comparison table for 2–4 same-category products with quick add-to-cart. */
export function ProductCompare() {
  const [params, setParams] = useSearchParams();
  const { items: storedItems } = useCompare();
  const [selectedVariants, setSelectedVariants] = useState<Record<number, number>>({});
  const [addedVariantIds, setAddedVariantIds] = useState<Record<number, boolean>>({});
  const [cartError, setCartError] = useState<string | null>(null);
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const [lastCategoryId, setLastCategoryId] = useState<number | null>(null);

  const urlParsed = useMemo(() => parseUrlIds(params), [params]);
  const ids = urlParsed ? urlParsed.ids : storedItems.map(i => i.id).slice(0, MAX_COMPARE_ITEMS);
  const urlInvalid = Boolean(urlParsed && !urlParsed.valid);

  const compareQuery = useQuery({
    queryKey: ['catalog', 'product-compare', ids.join(',')],
    queryFn: ({ signal }) => fetchCompareProducts(ids, signal),
    enabled: !urlInvalid && ids.length >= MIN_COMPARE_ITEMS && ids.length <= MAX_COMPARE_ITEMS,
    retry: false,
  });

  const handleClearAll = () => {
    clearCompareItems();
    setLastCategoryId(null);
    setParams({});
  };

  const handleRemove = (productId: number) => {
    if (compareQuery.data?.categoryId) {
      setLastCategoryId(compareQuery.data.categoryId);
    }
    removeCompareItem(productId);
    const nextIds = ids.filter(id => id !== productId);
    if (nextIds.length > 0) {
      setParams({ ids: nextIds.join(',') });
    } else {
      setParams({});
    }
  };

  const handleAddToCart = (product: CompareProductItem, variant: VariantItem) => {
    const res = addToCart({
      productId: product.id,
      variantId: variant.id,
      sku: variant.sku,
      variantName: variant.variantName,
      productName: product.name,
      slug: product.slug,
      salePrice: variant.salePrice,
      stockQuantity: variant.stockQuantity,
      imageUrl: product.primaryImageUrl,
    });
    if (!res.ok) {
      setCartError(res.error);
      return;
    }
    setCartError(null);
    setAddedVariantIds(prev => ({ ...prev, [variant.id]: true }));
  };

  if (urlInvalid && urlParsed?.errorMessage) {
    return (
      <section className="mx-auto max-w-4xl space-y-4 rounded-lg bg-white p-6 text-left text-gray-900">
        <h1 className="m-0! text-2xl! font-bold! text-gray-900!">So sánh sản phẩm</h1>
        <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">{urlParsed.errorMessage}</p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleClearAll}
            className="rounded border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50"
          >
            Xóa danh sách so sánh
          </button>
          <Link
            to="/products"
            className="inline-block rounded bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Chọn sản phẩm để so sánh
          </Link>
        </div>
      </section>
    );
  }

  if (ids.length < MIN_COMPARE_ITEMS) {
    const categoryId = lastCategoryId ?? storedItems[0]?.categoryId;
    return (
      <section className="mx-auto max-w-4xl space-y-4 rounded-lg bg-white p-6 text-left text-gray-900">
        <h1 className="m-0! text-2xl! font-bold! text-gray-900!">So sánh sản phẩm</h1>
        <p className="text-gray-600">
          Vui lòng chọn từ {MIN_COMPARE_ITEMS} đến {MAX_COMPARE_ITEMS} sản phẩm cùng danh mục để bắt đầu so sánh trực diện.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link
            to={categoryId ? `/products?categoryId=${categoryId}` : '/products'}
            className="inline-block rounded bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Chọn sản phẩm để so sánh
          </Link>
          {(ids.length > 0 || storedItems.length > 0) && (
            <button
              type="button"
              onClick={handleClearAll}
              className="rounded border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              Xóa danh sách so sánh
            </button>
          )}
        </div>
      </section>
    );
  }

  if (compareQuery.isPending) {
    return (
      <div className="mx-auto max-w-7xl rounded-lg bg-white p-6 text-gray-600" role="status">
        Đang tải dữ liệu so sánh...
      </div>
    );
  }

  if (compareQuery.isError || !compareQuery.data) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 rounded-lg bg-white p-6 text-left text-red-700" role="alert">
        <p>{compareQuery.isError ? getApiErrorMessage(compareQuery.error) : 'Không thể tải dữ liệu so sánh.'}</p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => { void compareQuery.refetch(); }}
            className="rounded border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50"
          >
            Thử lại
          </button>
          <button
            type="button"
            onClick={handleClearAll}
            className="rounded border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50"
          >
            Xóa danh sách so sánh
          </button>
          <Link
            to="/products"
            className="inline-block rounded bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Quay lại danh sách sản phẩm
          </Link>
        </div>
      </div>
    );
  }

  const { categoryId, categoryName, products, attributes } = compareQuery.data;

  const activeVariants = new Map<number, VariantItem | null>();
  for (const p of products) {
    const chosenId = selectedVariants[p.id];
    const variant = (chosenId ? p.variants.find(v => v.id === chosenId) : undefined) ?? defaultVariant(p);
    activeVariants.set(p.id, variant);
  }

  const visibleAttributes = onlyDifferences
    ? attributes.filter(attr => {
        const vals = products.map(p =>
          normalizeSpecForDiff(
            resolveSpecValue(p.specifications, attr.specAttributeId, activeVariants.get(p.id)?.id ?? null),
          ));
        return new Set(vals).size > 1;
      })
    : attributes;

  return (
    <section className="mx-auto max-w-7xl space-y-5 rounded-lg bg-white p-4 text-left text-gray-900 md:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <p className="text-sm text-gray-500">
            <Link to="/products" className="hover:text-blue-700 hover:underline">Sản phẩm</Link>
            {' / '}
            <Link to={`/products?categoryId=${categoryId}`} className="hover:text-blue-700 hover:underline">
              {categoryName}
            </Link>
            {' / '}
            <span className="text-gray-900">So sánh</span>
          </p>
          <h1 className="m-0! text-2xl! font-bold! tracking-normal! text-gray-900!">
            {`So sánh ${categoryName} (${products.length} sản phẩm)`}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <input
              type="checkbox"
              checked={onlyDifferences}
              onChange={e => setOnlyDifferences(e.target.checked)}
            />
            Chỉ hiện điểm khác biệt
          </label>
          {products.length < MAX_COMPARE_ITEMS && (
            <Link
              to={`/products?categoryId=${categoryId}`}
              className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              + Thêm sản phẩm
            </Link>
          )}
        </div>
      </header>

      {cartError && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded bg-red-50 px-3 py-2 text-sm text-red-800">
          <span>{cartError}</span>
          <button
            type="button"
            onClick={() => setCartError(null)}
            className="rounded px-2 py-0.5 text-xs font-semibold hover:bg-red-100"
          >
            Đóng
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-gray-200">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 align-top">
              <th
                scope="col"
                className="sticky left-0 z-10 w-44 min-w-[140px] border-r border-gray-200 bg-gray-50 p-3 font-semibold text-gray-700"
              >
                Sản phẩm
              </th>
              {products.map(product => (
                <th
                  key={product.id}
                  scope="col"
                  className="min-w-[210px] border-r border-gray-200 p-3 font-normal last:border-r-0"
                >
                  <div className="space-y-2">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRemove(product.id)}
                        aria-label={`Xóa ${product.name} khỏi bảng so sánh`}
                        className="rounded border border-gray-300 bg-white px-2 py-0.5 text-xs text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                      >
                        × Xóa
                      </button>
                    </div>
                    <Link to={`/products/${product.slug}`} className="block">
                      <div className="flex aspect-[4/3] items-center justify-center rounded bg-white p-2">
                        {product.primaryImageUrl ? (
                          <img
                            src={product.primaryImageUrl}
                            alt={product.name}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <span className="text-xs text-gray-400">Chưa có ảnh</span>
                        )}
                      </div>
                      <p className="mt-2 font-semibold text-gray-900 hover:text-blue-700 hover:underline">
                        {product.name}
                      </p>
                    </Link>
                    {product.variants.length > 1 && (
                      <label className="block text-xs text-gray-600">
                        <span className="sr-only">Chọn phiên bản cho {product.name}</span>
                        <select
                          className="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-900"
                          value={activeVariants.get(product.id)?.id ?? ''}
                          onChange={e =>
                            setSelectedVariants(prev => ({ ...prev, [product.id]: Number(e.target.value) }))
                          }
                        >
                          {product.variants.map(v => (
                            <option key={v.id} value={v.id}>
                              {v.variantName} ({v.sku})
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody className="divide-y divide-gray-200">
            <tr>
              <th scope="row" className="sticky left-0 z-10 border-r border-gray-200 bg-gray-50 p-3 font-medium text-gray-700">
                Giá bán
              </th>
              {products.map(product => {
                const v = activeVariants.get(product.id) ?? null;
                const discounted = v ? v.listPrice > v.salePrice : false;
                return (
                  <td key={product.id} className="border-r border-gray-200 p-3 last:border-r-0">
                    {v ? (
                      <div>
                        <span className="text-base font-bold text-red-700">{formatPrice(v.salePrice)}</span>
                        {discounted && (
                          <span className="ml-2 text-xs text-gray-500 line-through">{formatPrice(v.listPrice)}</span>
                        )}
                      </div>
                    ) : '—'}
                  </td>
                );
              })}
            </tr>

            <tr>
              <th scope="row" className="sticky left-0 z-10 border-r border-gray-200 bg-gray-50 p-3 font-medium text-gray-700">
                Thương hiệu
              </th>
              {products.map(product => (
                <td key={product.id} className="border-r border-gray-200 p-3 text-gray-900 last:border-r-0">
                  {product.brandName}
                </td>
              ))}
            </tr>

            <tr>
              <th scope="row" className="sticky left-0 z-10 border-r border-gray-200 bg-gray-50 p-3 font-medium text-gray-700">
                Tình trạng kho
              </th>
              {products.map(product => {
                const badge = stockBadge(activeVariants.get(product.id) ?? null);
                return (
                  <td key={product.id} className={`border-r border-gray-200 p-3 last:border-r-0 ${badge.className}`}>
                    {badge.text}
                  </td>
                );
              })}
            </tr>

            <tr>
              <th scope="row" className="sticky left-0 z-10 border-r border-gray-200 bg-gray-50 p-3 font-medium text-gray-700">
                Bảo hành &amp; Tình trạng
              </th>
              {products.map(product => (
                <td key={product.id} className="border-r border-gray-200 p-3 text-gray-900 last:border-r-0">
                  {product.warrantyMonths} tháng · {CONDITION_LABELS[product.conditionType] ?? product.conditionType}
                </td>
              ))}
            </tr>

            <tr>
              <th scope="row" className="sticky left-0 z-10 border-r border-gray-200 bg-gray-50 p-3 font-medium text-gray-700">
                Đánh giá
              </th>
              {products.map(product => (
                <td key={product.id} className="border-r border-gray-200 p-3 text-gray-900 last:border-r-0">
                  {product.reviewCount > 0
                    ? `★ ${Number(product.avgRating).toFixed(1)} (${product.reviewCount} đánh giá)`
                    : 'Chưa có đánh giá'}
                </td>
              ))}
            </tr>

            {onlyDifferences && attributes.length > 0 && visibleAttributes.length === 0 ? (
              <tr>
                <th scope="row" className="sticky left-0 z-10 border-r border-gray-200 bg-gray-50 p-3 font-medium text-gray-700">
                  Thông số kỹ thuật
                </th>
                <td colSpan={products.length} className="p-3 text-gray-500">
                  Tất cả thông số kỹ thuật đều giống nhau.
                </td>
              </tr>
            ) : (
              visibleAttributes.map(attr => (
                <tr key={attr.specAttributeId}>
                  <th scope="row" className="sticky left-0 z-10 border-r border-gray-200 bg-gray-50 p-3 font-medium text-gray-700">
                    {attr.name}
                  </th>
                  {products.map(product => (
                    <td key={product.id} className="border-r border-gray-200 p-3 text-gray-900 last:border-r-0">
                      {resolveSpecValue(
                        product.specifications,
                        attr.specAttributeId,
                        activeVariants.get(product.id)?.id ?? null,
                      )}
                    </td>
                  ))}
                </tr>
              ))
            )}

            <tr className="bg-gray-50">
              <th scope="row" className="sticky left-0 z-10 border-r border-gray-200 bg-gray-50 p-3 font-medium text-gray-700">
                Thao tác
              </th>
              {products.map(product => {
                const v = activeVariants.get(product.id) ?? null;
                const outOfStock = !v || v.stockQuantity <= 0;
                const added = Boolean(v && addedVariantIds[v.id]);
                return (
                  <td key={product.id} className="border-r border-gray-200 p-3 last:border-r-0">
                    <button
                      type="button"
                      disabled={outOfStock}
                      onClick={() => v && handleAddToCart(product, v)}
                      className="w-full rounded bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-600"
                    >
                      {outOfStock ? 'Hết hàng' : added ? '✓ Đã thêm vào giỏ' : 'Thêm vào giỏ'}
                    </button>
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
