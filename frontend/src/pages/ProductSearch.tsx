import { useId, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { getApiErrorMessage } from '../lib/apiFeedback';
import { toggleCompareItem, useCompare } from '../lib/compareStore';
import { AddToCartButton } from '../components/AddToCartButton';
import {
  SORT_OPTIONS, fetchBrands, fetchCategories, fetchSpecAttributes, formatPrice,
  hasActiveFilters, parseFilters, searchProducts, toQuery, toggle,
} from '../lib/productSearch';
import type { CategoryItem, ProductFilters, ProductSummary, SortOption, SpecAttribute } from '../lib/productSearch';

const control = 'rounded border border-gray-300 bg-white px-3 py-2 text-gray-900 disabled:opacity-50';

/** Backend validation messages are safe to show (e.g. a spec that no longer exists in the category). */
function searchError(error: unknown) {
  if (axios.isAxiosError(error) && error.response?.status === 400) {
    const message = error.response.data?.error?.message;
    if (typeof message === 'string') return `${message}. Hãy điều chỉnh hoặc xóa bộ lọc.`;
  }
  return getApiErrorMessage(error);
}

/** N1-32 / BF-02: search by name or SKU, faceted filters, sorting and server-side pagination. */
export function ProductSearch() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseFilters(params), [params]);
  const [showFilters, setShowFilters] = useState(false);

  const apply = (next: Partial<ProductFilters>) => setParams(toQuery({ ...filters, page: 0, ...next }));
  const clearAll = () => setParams(new URLSearchParams());

  const categories = useQuery({ queryKey: ['catalog', 'categories'], queryFn: ({ signal }) => fetchCategories(signal) });
  const brands = useQuery({
    queryKey: ['catalog', 'brands', filters.categoryId],
    queryFn: ({ signal }) => fetchBrands(filters.categoryId, signal),
  });
  const specs = useQuery({
    queryKey: ['catalog', 'spec-attributes', filters.categoryId],
    queryFn: ({ signal }) => fetchSpecAttributes(filters.categoryId as number, signal),
    enabled: filters.categoryId !== null,
  });
  const products = useQuery({
    queryKey: ['catalog', 'products', toQuery(filters).toString()],
    queryFn: ({ signal }) => searchProducts(filters, signal),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const page = products.data;
  const categoryName = categories.data?.find(c => c.id === filters.categoryId)?.name;
  // A shared/bookmarked URL can point past the last page after the catalog shrinks.
  const beyondLastPage = Boolean(page && page.meta.totalPages > 0 && filters.page >= page.meta.totalPages);

  return (
    <section className="mx-auto max-w-7xl space-y-4 rounded-lg bg-white p-4 text-left text-gray-900">
      <header className="space-y-3">
        {/* index.css styles h1/h2 globally (unlayered), so utilities need `!` to win. */}
        <h1 className="m-0! text-2xl! font-bold! tracking-normal! text-gray-900!">{categoryName ?? 'Tất cả sản phẩm'}</h1>
        <KeywordForm key={filters.keyword} keyword={filters.keyword} onSearch={keyword => apply({ keyword })} />
        {(categories.data?.length ?? 0) > 0 && (
          <nav aria-label="Danh mục linh kiện" className="flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => apply({ categoryId: null, brandIds: [], specs: {} })}
              aria-pressed={filters.categoryId === null}
              className={`shrink-0 rounded-full border px-3 py-1 text-sm transition ${
                filters.categoryId === null
                  ? 'border-blue-600 bg-blue-50 font-medium text-blue-700'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              Tất cả
            </button>
            {(categories.data ?? [])
              .filter(c => c.parentId === null || !categories.data?.some(p => p.id === c.parentId))
              .map(cat => {
                const selectedCat = categories.data?.find(c => c.id === filters.categoryId);
                const active = filters.categoryId === cat.id || selectedCat?.parentId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => apply({ categoryId: cat.id, brandIds: [], specs: {} })}
                    aria-pressed={active}
                    className={`shrink-0 rounded-full border px-3 py-1 text-sm transition ${
                      active
                        ? 'border-blue-600 bg-blue-50 font-medium text-blue-700'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    {cat.name}
                  </button>
                );
              })}
          </nav>
        )}
      </header>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="lg:hidden">
          <button type="button" className={control} aria-expanded={showFilters} aria-controls="product-filters"
            onClick={() => setShowFilters(open => !open)}>
            {showFilters ? 'Ẩn bộ lọc' : 'Bộ lọc'}
          </button>
        </div>
        <aside id="product-filters" aria-label="Bộ lọc sản phẩm"
          className={`${showFilters ? 'block' : 'hidden'} w-full shrink-0 space-y-5 rounded-lg border border-gray-200 bg-white p-4 lg:block lg:w-72`}>
          <CategoryFilter categories={categories.data ?? []} selected={filters.categoryId}
            onSelect={categoryId => apply({ categoryId, brandIds: [], specs: {} })} />
          <fieldset className="space-y-2">
            <legend className="font-semibold">Thương hiệu</legend>
            {brands.isError && <p className="text-sm text-red-700">Không tải được danh sách thương hiệu.</p>}
            {(brands.data ?? []).map(brand => (
              <label key={brand.id} className="flex items-center gap-2">
                <input type="checkbox" checked={filters.brandIds.includes(brand.id)}
                  onChange={() => apply({ brandIds: toggle(filters.brandIds, brand.id) })} />
                <span>{brand.name}</span>
                {filters.categoryId !== null && <span className="text-sm text-gray-500">({brand.productCount})</span>}
              </label>
            ))}
          </fieldset>
          <PriceFilter key={`${filters.minPrice}-${filters.maxPrice}`} min={filters.minPrice} max={filters.maxPrice}
            onApply={(minPrice, maxPrice) => apply({ minPrice, maxPrice })} />
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={filters.inStock} onChange={() => apply({ inStock: !filters.inStock })} />
            Chỉ hiện sản phẩm còn hàng
          </label>
          {filters.categoryId !== null && (specs.data ?? []).map(attribute => (
            <SpecFilterGroup key={attribute.id} attribute={attribute} selected={filters.specs[attribute.code] ?? []}
              onChange={values => apply({ specs: { ...filters.specs, [attribute.code]: values } })} />
          ))}
          {hasActiveFilters(filters) && (
            <button type="button" className={`${control} w-full`} onClick={clearAll}>Xóa bộ lọc</button>
          )}
        </aside>

        <div className="min-w-0 flex-1 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" aria-live="polite">
              {page ? `${page.meta.totalElements} sản phẩm` : products.isPending ? 'Đang tải sản phẩm...' : ''}
              {products.isFetching && page ? ' · Đang cập nhật...' : ''}
            </p>
            <label className="flex items-center gap-2">
              Sắp xếp
              <select className={control} value={filters.sort}
                onChange={event => apply({ sort: event.target.value as SortOption })}>
                {SORT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          </div>

          {products.isError && (
            <div role="alert" className="space-y-3 rounded bg-red-50 p-4 text-red-800">
              <p>{searchError(products.error)}</p>
              <div className="flex flex-wrap gap-3">
                <button type="button" className={control} onClick={() => { void products.refetch(); }}>Thử lại</button>
                {hasActiveFilters(filters) && <button type="button" className={control} onClick={clearAll}>Xóa bộ lọc</button>}
              </div>
            </div>
          )}

          {page && !products.isError && !beyondLastPage && (page.items.length === 0 ? (
            <div className="space-y-3 rounded-lg border border-dashed border-gray-300 p-8 text-center">
              <p className="font-semibold">Không tìm thấy sản phẩm phù hợp.</p>
              <p className="text-gray-600">Hãy thử từ khóa khác hoặc nới lỏng bộ lọc.</p>
              {hasActiveFilters(filters) && <button type="button" className={control} onClick={clearAll}>Xóa bộ lọc</button>}
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Kết quả tìm kiếm">
              {page.items.map(product => <ProductCard key={product.id} product={product} />)}
            </ul>
          ))}

          {page && page.meta.totalPages > 1 && (
            <nav className="flex flex-wrap items-center justify-center gap-3" aria-label="Phân trang sản phẩm">
              <button type="button" className={control} disabled={filters.page === 0 || products.isFetching}
                onClick={() => apply({ page: filters.page - 1 })}>Trang trước</button>
              <span>Trang {filters.page + 1} / {page.meta.totalPages}</span>
              <button type="button" className={control}
                disabled={filters.page + 1 >= page.meta.totalPages || products.isFetching}
                onClick={() => apply({ page: filters.page + 1 })}>Trang sau</button>
            </nav>
          )}
          {page && beyondLastPage && (
            <p className="space-x-3 text-center">
              <span>Trang này không còn sản phẩm.</span>
              <button type="button" className={control} onClick={() => apply({ page: page.meta.totalPages - 1 })}>
                Về trang cuối
              </button>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function KeywordForm({ keyword, onSearch }: { keyword: string; onSearch: (keyword: string) => void }) {
  // Remounted via `key` when the URL keyword changes (back/forward, "Xóa bộ lọc").
  const [value, setValue] = useState(keyword);
  const submit = (event: FormEvent) => { event.preventDefault(); onSearch(value.trim()); };
  return (
    <form role="search" className="flex gap-2" onSubmit={submit}>
      <label className="sr-only" htmlFor="product-keyword">Tìm sản phẩm</label>
      <input id="product-keyword" type="search" className={`${control} min-w-0 flex-1`} value={value} maxLength={100}
        placeholder="Tên linh kiện hoặc mã SKU, ví dụ: RTX 4070, 7800X3D" onChange={event => setValue(event.target.value)} />
      <button type="submit" className={control}>Tìm kiếm</button>
    </form>
  );
}

function CategoryFilter({ categories, selected, onSelect }:
  { categories: CategoryItem[]; selected: number | null; onSelect: (id: number | null) => void }) {
  const roots = categories.filter(c => c.parentId === null || !categories.some(p => p.id === c.parentId));
  const children = (id: number) => categories.filter(c => c.parentId === id);
  const option = (category: CategoryItem, depth: number) => (
    <li key={category.id}>
      <label className="flex items-center gap-2" style={{ paddingLeft: `${depth * 1}rem` }}>
        <input type="radio" name="category" checked={selected === category.id} onChange={() => onSelect(category.id)} />
        {category.name}
      </label>
      {children(category.id).length > 0 && <ul>{children(category.id).map(child => option(child, depth + 1))}</ul>}
    </li>
  );
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold">Danh mục</legend>
      <ul className="space-y-1">
        <li>
          <label className="flex items-center gap-2">
            <input type="radio" name="category" checked={selected === null} onChange={() => onSelect(null)} />
            Tất cả danh mục
          </label>
        </li>
        {roots.map(category => option(category, 0))}
      </ul>
    </fieldset>
  );
}

function PriceFilter({ min, max, onApply }:
  { min: number | null; max: number | null; onApply: (min: number | null, max: number | null) => void }) {
  const [from, setFrom] = useState(min === null ? '' : String(min));
  const [to, setTo] = useState(max === null ? '' : String(max));
  const [error, setError] = useState('');
  const id = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const lower = from.trim() === '' ? null : Number(from);
    const upper = to.trim() === '' ? null : Number(to);
    if ((lower !== null && (!Number.isFinite(lower) || lower < 0)) || (upper !== null && (!Number.isFinite(upper) || upper < 0))) {
      setError('Giá phải là số không âm.');
      return;
    }
    if (lower !== null && upper !== null && lower > upper) {
      setError('Giá từ không được lớn hơn giá đến.');
      return;
    }
    setError('');
    onApply(lower, upper);
  };
  return (
    <form className="space-y-2" onSubmit={submit} aria-labelledby={`${id}-legend`}>
      <p id={`${id}-legend`} className="font-semibold">Khoảng giá (VNĐ)</p>
      <div className="flex items-center gap-2">
        <input aria-label="Giá từ" inputMode="numeric" className={`${control} w-full min-w-0`} value={from}
          placeholder="Từ" onChange={event => setFrom(event.target.value)} />
        <span aria-hidden="true">–</span>
        <input aria-label="Giá đến" inputMode="numeric" className={`${control} w-full min-w-0`} value={to}
          placeholder="Đến" onChange={event => setTo(event.target.value)} />
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="submit" className={`${control} w-full`}>Áp dụng giá</button>
    </form>
  );
}

function SpecFilterGroup({ attribute, selected, onChange }:
  { attribute: SpecAttribute; selected: string[]; onChange: (values: string[]) => void }) {
  if (attribute.options.length === 0) return null;
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold">{attribute.name}{attribute.unit ? ` (${attribute.unit})` : ''}</legend>
      <div className="max-h-48 space-y-1 overflow-y-auto">
        {attribute.options.map(option => (
          <label key={option.value} className="flex items-center gap-2">
            <input type="checkbox" checked={selected.includes(option.value)}
              onChange={() => onChange(toggle(selected, option.value))} />
            <span>{option.label}</span>
            <span className="text-sm text-gray-500">({option.productCount})</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ProductCard({ product }: { product: ProductSummary }) {
  const discounted = product.minListPrice > product.minSalePrice;
  const detailPath = `/products/${product.slug}`;
  const { items: compareItems } = useCompare();
  const inCompare = compareItems.some(item => item.id === product.id);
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
    });
  };
  return (
    <li className="flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white transition hover:shadow-md">
      <Link to={detailPath} className="flex aspect-[4/3] items-center justify-center bg-gray-50">
        {product.primaryImageUrl
          ? <img src={product.primaryImageUrl} alt={product.name} loading="lazy" className="h-full w-full object-contain" />
          : <span className="text-sm text-gray-400">Chưa có ảnh</span>}
      </Link>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="text-xs uppercase text-gray-500">{product.brandName} · {product.categoryName}</p>
        <h2 className="m-0! text-base! font-semibold! leading-snug! tracking-normal! text-gray-900!">
          <Link to={detailPath} className="hover:text-blue-700 hover:underline">
            {product.name}
          </Link>
        </h2>
        {product.reviewCount > 0 && (
          <p className="text-sm text-gray-600" aria-label={`${product.avgRating} trên 5 sao, ${product.reviewCount} đánh giá`}>
            {`★ ${Number(product.avgRating).toFixed(1)} (${product.reviewCount})`}
          </p>
        )}
        <div className="mt-auto pt-2">
          <p className="text-lg font-bold text-red-700">{formatPrice(product.minSalePrice)}</p>
          {discounted && <p className="text-sm text-gray-500 line-through">{formatPrice(product.minListPrice)}</p>}
          <div className="mt-1 flex items-center justify-between gap-2">
            <p className={`text-sm ${product.inStock ? 'text-green-700' : 'text-gray-500'}`}>
              {product.inStock ? 'Còn hàng' : 'Hết hàng'}
            </p>
            <button
              type="button"
              onClick={handleToggleCompare}
              aria-pressed={inCompare}
              className={`rounded border px-2 py-1 text-xs font-medium transition ${
                inCompare
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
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
