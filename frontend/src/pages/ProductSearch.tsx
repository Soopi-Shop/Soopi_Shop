import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams, Link } from 'react-router-dom';
import axios from 'axios';
import { getApiErrorMessage } from '../lib/apiFeedback';
import { formatCategoryName } from '../lib/catalogMedia';
import { BralderProductCard } from '../components/BralderProductCard';
import {
  SORT_OPTIONS, fetchBrands, fetchCategories, fetchSpecAttributes,
  hasActiveFilters, parseFilters, searchProducts, toQuery, toggle,
} from '../lib/productSearch';
import type { CategoryItem, ProductFilters, SortOption, SpecAttribute } from '../lib/productSearch';

const control = 'rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:opacity-50';
const PRICE_SLIDER_MAX = 55_000_000;
const PRICE_PRESETS: { label: string; min: number | null; max: number | null }[] = [
  { label: 'Dưới 5 triệu', min: 0, max: 5_000_000 },
  { label: '5 – 10 triệu', min: 5_000_000, max: 10_000_000 },
  { label: '10 – 20 triệu', min: 10_000_000, max: 20_000_000 },
  { label: 'Trên 20 triệu', min: 20_000_000, max: null },
];
const numFormat = new Intl.NumberFormat('vi-VN');

function parsePriceInput(raw: string): number | null {
  const cleaned = raw.replace(/[.\s]/g, '').trim();
  if (cleaned === '') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) && value >= 0 ? value : NaN;
}

/** Backend validation messages are safe to show (e.g. a spec that no longer exists in the category). */
function searchError(error: unknown) {
  if (axios.isAxiosError(error) && error.response?.status === 400) {
    const message = error.response.data?.error?.message;
    if (typeof message === 'string') return `${message}. Hãy điều chỉnh hoặc xóa bộ lọc.`;
  }
  return getApiErrorMessage(error);
}

function FilterAccordion({
  title,
  badge,
  hasActive,
  children,
}: {
  title: string;
  badge?: string;
  hasActive: boolean;
  children: ReactNode;
}) {
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const isOpen = manualOpen !== null ? manualOpen : hasActive;

  return (
    <div className="py-4">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setManualOpen(!isOpen)}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="flex items-center gap-2 text-base font-bold text-zinc-950">
          <span>{title}</span>
          {badge && (
            <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-bold text-white">
              {badge}
            </span>
          )}
        </span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div className={isOpen ? 'mt-3.5' : 'hidden'}>{children}</div>
    </div>
  );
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
  const rawCategoryName = categories.data?.find(c => c.id === filters.categoryId)?.name;
  const categoryName = rawCategoryName ? formatCategoryName(rawCategoryName) : undefined;
  // A shared/bookmarked URL can point past the last page after the catalog shrinks.
  const beyondLastPage = Boolean(page && page.meta.totalPages > 0 && filters.page >= page.meta.totalPages);

  return (
    <section className="mx-auto max-w-7xl space-y-6 rounded-lg bg-white p-4 text-left text-gray-900 sm:p-6">
      <header className="mb-2 space-y-5 border-b border-zinc-200 pb-6">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs font-medium text-zinc-500">
          <Link to="/" className="transition hover:text-zinc-950">Trang chủ</Link>
          <span aria-hidden="true">/</span>
          <Link to="/products" className="transition hover:text-zinc-950">Sản phẩm</Link>
          {categoryName && (
            <>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-zinc-950">{categoryName}</span>
            </>
          )}
        </nav>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* index.css styles h1/h2 globally (unlayered), so utilities need `!` to win. */}
          <h1 className="m-0! text-2xl! font-extrabold! tracking-tight! text-zinc-950! sm:text-3xl!">
            {categoryName ?? 'Tất cả sản phẩm'}
          </h1>
          {categoryName && (
            <button
              type="button"
              onClick={() => apply({ categoryId: null, brandIds: [], specs: {} })}
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-300 bg-zinc-50 px-3 py-1 text-xs font-semibold text-zinc-700 transition hover:border-zinc-900 hover:bg-white hover:text-zinc-950"
            >
              <span>Danh mục: {categoryName}</span>
              <span aria-hidden="true" className="text-sm leading-none">&times;</span>
            </button>
          )}
        </div>

        <KeywordForm key={filters.keyword} keyword={filters.keyword} onSearch={keyword => apply({ keyword })} />
      </header>

      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <div className="lg:hidden">
          <button type="button" className={control} aria-expanded={showFilters} aria-controls="product-filters"
            onClick={() => setShowFilters(open => !open)}>
            {showFilters ? 'Ẩn bộ lọc' : 'Bộ lọc'}
          </button>
        </div>

        <aside
          id="product-filters"
          aria-label="Bộ lọc sản phẩm"
          className={`${showFilters ? 'block' : 'hidden'} w-full shrink-0 divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white px-5 py-2 lg:block lg:w-80`}
        >
          <FilterAccordion
            title="Danh mục"
            badge={filters.categoryId !== null ? '1' : undefined}
            hasActive={filters.categoryId !== null}
          >
            <CategoryFilter
              categories={categories.data ?? []}
              selected={filters.categoryId}
              onSelect={categoryId => apply({ categoryId, brandIds: [], specs: {} })}
            />
          </FilterAccordion>

          <FilterAccordion
            title="Thương hiệu"
            badge={filters.brandIds.length > 0 ? String(filters.brandIds.length) : undefined}
            hasActive={filters.brandIds.length > 0}
          >
            <fieldset className="space-y-1.5">
              <legend className="sr-only">Thương hiệu</legend>
              {brands.isError && <p className="text-sm text-red-700">Không tải được danh sách thương hiệu.</p>}
              {(brands.data ?? []).map(brand => (
                <label
                  key={brand.id}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13.5px] leading-relaxed text-zinc-700 hover:bg-zinc-50 [&_input]:h-4 [&_input]:w-4 [&_input]:accent-zinc-950"
                >
                  <input
                    type="checkbox"
                    checked={filters.brandIds.includes(brand.id)}
                    onChange={() => apply({ brandIds: toggle(filters.brandIds, brand.id) })}
                  /><span>{brand.name}</span>
                  {filters.categoryId !== null && (
                    <span className="text-xs text-zinc-400">({brand.productCount})</span>
                  )}
                </label>
              ))}
            </fieldset>
          </FilterAccordion>

          <FilterAccordion
            title="Khoảng giá"
            badge={filters.minPrice !== null || filters.maxPrice !== null ? 'Lọc' : undefined}
            hasActive={filters.minPrice !== null || filters.maxPrice !== null}
          >
            <PriceFilter
              key={`${filters.minPrice}-${filters.maxPrice}`}
              min={filters.minPrice}
              max={filters.maxPrice}
              onApply={(minPrice, maxPrice) => apply({ minPrice, maxPrice })}
            />
          </FilterAccordion>

          {filters.categoryId !== null && (specs.data ?? []).map(attribute => (
            <SpecFilterGroup
              key={attribute.id}
              attribute={attribute}
              selected={filters.specs[attribute.code] ?? []}
              onChange={values => apply({ specs: { ...filters.specs, [attribute.code]: values } })}
            />
          ))}

          <div className="space-y-3 py-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-zinc-900">
              <input
                type="checkbox"
                className="h-4 w-4 rounded accent-zinc-950"
                checked={filters.inStock}
                onChange={() => apply({ inStock: !filters.inStock })}
              />
              Chỉ hiện sản phẩm còn hàng
            </label>

            {hasActiveFilters(filters) && (
              <button type="button" className={`${control} w-full font-semibold`} onClick={clearAll}>
                Xóa bộ lọc
              </button>
            )}
          </div>
        </aside>

        <div className="min-w-0 flex-1 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" aria-live="polite">
              {page ? `${page.meta.totalElements} sản phẩm` : products.isPending ? 'Đang tải sản phẩm...' : ''}
              {products.isFetching && page ? ' · Đang cập nhật...' : ''}
            </p>
            <SortDropdown value={filters.sort} onChange={sort => apply({ sort })} />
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
              {page.items.map(product => <BralderProductCard key={product.id} product={product} showSold />)}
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

function SortDropdown({ value, onChange }: { value: SortOption; onChange: (sort: SortOption) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const currentLabel = SORT_OPTIONS.find(option => option.value === value)?.label ?? 'Hàng mới về';

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Sắp xếp theo: ${currentLabel}`}
        onClick={() => setOpen(prev => !prev)}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-950 transition hover:text-zinc-700"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="h-4 w-4 text-zinc-800"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 5v11m0 0-3-3m3 3 3-3M16 5v11m0 0-3-3m3 3 3-3M4 20h16" />
        </svg>
        <span className={`pb-0.5 ${open ? 'border-b border-zinc-950' : ''}`}>Sắp xếp theo</span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Sắp xếp theo"
          className="absolute right-0 top-full z-20 mt-3 w-64 overflow-hidden rounded-xl border border-zinc-200/80 bg-white shadow-xl shadow-zinc-900/10"
        >
          <div className="divide-y divide-zinc-200">
            {SORT_OPTIONS.map(option => {
              const selected = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between px-5 py-3.5 text-left text-sm transition hover:bg-zinc-50 ${
                    selected ? 'font-semibold text-zinc-950' : 'font-normal text-zinc-800'
                  }`}
                >
                  <span>{option.label}</span>
                  {selected && (
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      className="h-4 w-4 text-zinc-950"
                      aria-hidden="true"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="m5 13 4 4L19 7" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function KeywordForm({ keyword, onSearch }: { keyword: string; onSearch: (keyword: string) => void }) {
  // Remounted via `key` when the URL keyword changes (back/forward, "Xóa bộ lọc").
  const [value, setValue] = useState(keyword);
  const submit = (event: FormEvent) => { event.preventDefault(); onSearch(value.trim()); };
  return (
    <form
      role="search"
      className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-zinc-50/80 p-2 sm:flex-row sm:items-center"
      onSubmit={submit}
    >
      <label className="sr-only" htmlFor="product-keyword">Tìm sản phẩm</label>
      <div className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 focus-within:border-zinc-950 focus-within:ring-2 focus-within:ring-zinc-950/10">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="h-4 w-4 shrink-0 text-zinc-400"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          id="product-keyword"
          type="search"
          className="min-w-0 flex-1 bg-transparent text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none"
          value={value}
          maxLength={100}
          placeholder="Tên linh kiện hoặc mã SKU, ví dụ: RTX 4070, 7800X3D"
          onChange={event => setValue(event.target.value)}
        />
      </div>
      <button
        type="submit"
        className="shrink-0 rounded-xl bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800"
      >
        Tìm kiếm
      </button>
    </form>
  );
}

function CategoryFilter({ categories, selected, onSelect }:
  { categories: CategoryItem[]; selected: number | null; onSelect: (id: number | null) => void }) {
  const roots = categories.filter(c => c.parentId === null || !categories.some(p => p.id === c.parentId));
  const children = (id: number) => categories.filter(c => c.parentId === id);
  const option = (category: CategoryItem, depth: number) => (
    <li key={category.id}>
      <label
        className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13.5px] leading-relaxed text-zinc-700 hover:bg-zinc-50"
        style={{ paddingLeft: `${0.5 + depth * 1}rem` }}
      >
        <input
          type="radio"
          name="category"
          className="h-4 w-4 accent-zinc-950"
          checked={selected === category.id}
          onChange={() => onSelect(category.id)}
        />
        <span>{formatCategoryName(category.name)}</span>
      </label>
      {children(category.id).length > 0 && (
        <ul className="space-y-1">{children(category.id).map(child => option(child, depth + 1))}</ul>
      )}
    </li>
  );
  return (
    <fieldset className="space-y-1.5">
      <legend className="sr-only">Danh mục</legend>
      <ul className="space-y-1">
        <li>
          <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13.5px] leading-relaxed text-zinc-700 hover:bg-zinc-50">
            <input
              type="radio"
              name="category"
              className="h-4 w-4 accent-zinc-950"
              checked={selected === null}
              onChange={() => onSelect(null)}
            />
            <span>Tất cả danh mục</span>
          </label>
        </li>
        {roots.map(category => option(category, 0))}
      </ul>
    </fieldset>
  );
}

function PriceFilter({ min, max, onApply }:
  { min: number | null; max: number | null; onApply: (min: number | null, max: number | null) => void }) {
  const [from, setFrom] = useState(min === null ? '' : numFormat.format(min));
  const [to, setTo] = useState(max === null ? '' : numFormat.format(max));
  const [sliderMin, setSliderMin] = useState(min ?? 0);
  const [sliderMax, setSliderMax] = useState(max !== null ? Math.min(max, PRICE_SLIDER_MAX) : PRICE_SLIDER_MAX);
  const [error, setError] = useState('');

  const leftPct = Math.max(0, Math.min(100, (sliderMin / PRICE_SLIDER_MAX) * 100));
  const rightPct = Math.max(0, Math.min(100, 100 - (sliderMax / PRICE_SLIDER_MAX) * 100));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const lower = parsePriceInput(from);
    const upper = parsePriceInput(to);
    if ((lower !== null && !Number.isFinite(lower)) || (upper !== null && !Number.isFinite(upper))) {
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

  const commitSlider = (nextMin: number, nextMax: number) => {
    onApply(nextMin > 0 ? nextMin : null, nextMax < PRICE_SLIDER_MAX ? nextMax : null);
  };

  return (
    <form className="space-y-4" onSubmit={submit} aria-label="Lọc theo khoảng giá">
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 focus-within:border-zinc-900 focus-within:bg-white">
          <input
            aria-label="Giá từ"
            inputMode="numeric"
            className="w-full min-w-0 bg-transparent text-[13.5px] font-medium text-zinc-900 tabular-nums focus:outline-none"
            value={from}
            placeholder="0"
            onChange={event => setFrom(event.target.value)}
          />
          <span className="ml-1 shrink-0 text-xs font-semibold text-zinc-500 underline">đ</span>
        </div>
        <span className="shrink-0 text-zinc-400" aria-hidden="true">—</span>
        <div className="flex min-w-0 flex-1 items-center rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 focus-within:border-zinc-900 focus-within:bg-white">
          <input
            aria-label="Giá đến"
            inputMode="numeric"
            className="w-full min-w-0 bg-transparent text-[13.5px] font-medium text-zinc-900 tabular-nums focus:outline-none"
            value={to}
            placeholder={numFormat.format(PRICE_SLIDER_MAX)}
            onChange={event => setTo(event.target.value)}
          />
          <span className="ml-1 shrink-0 text-xs font-semibold text-zinc-500 underline">đ</span>
        </div>
      </div>

      <div className="range-slider-wrap">
        <div className="range-track-bg" />
        <div className="range-track-fill" style={{ left: `${leftPct}%`, right: `${rightPct}%` }} />
        <input
          type="range"
          min={0}
          max={PRICE_SLIDER_MAX}
          step={100_000}
          value={sliderMin}
          aria-label="Thanh trượt giá tối thiểu"
          className="range-input"
          onChange={event => {
            const next = Math.min(Number(event.target.value), sliderMax - 500_000);
            setSliderMin(Math.max(0, next));
            setFrom(numFormat.format(Math.max(0, next)));
          }}
          onMouseUp={() => commitSlider(sliderMin, sliderMax)}
          onTouchEnd={() => commitSlider(sliderMin, sliderMax)}
          onKeyUp={() => commitSlider(sliderMin, sliderMax)}
        />
        <input
          type="range"
          min={0}
          max={PRICE_SLIDER_MAX}
          step={100_000}
          value={sliderMax}
          aria-label="Thanh trượt giá tối đa"
          className="range-input"
          onChange={event => {
            const next = Math.max(Number(event.target.value), sliderMin + 500_000);
            setSliderMax(Math.min(PRICE_SLIDER_MAX, next));
            setTo(numFormat.format(Math.min(PRICE_SLIDER_MAX, next)));
          }}
          onMouseUp={() => commitSlider(sliderMin, sliderMax)}
          onTouchEnd={() => commitSlider(sliderMin, sliderMax)}
          onKeyUp={() => commitSlider(sliderMin, sliderMax)}
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        {PRICE_PRESETS.map(preset => {
          const active = (min ?? 0) === (preset.min ?? 0) && max === preset.max;
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => onApply(preset.min, preset.max)}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                active
                  ? 'border-red-600 bg-red-50 text-red-700'
                  : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-400 hover:bg-white'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="submit" className={`${control} w-full font-semibold`}>Áp dụng giá</button>
    </form>
  );
}

function SpecFilterGroup({ attribute, selected, onChange }:
  { attribute: SpecAttribute; selected: string[]; onChange: (values: string[]) => void }) {
  if (attribute.options.length === 0) return null;
  const title = `${attribute.name}${attribute.unit ? ` (${attribute.unit})` : ''}`;
  return (
    <FilterAccordion
      title={title}
      badge={selected.length > 0 ? String(selected.length) : undefined}
      hasActive={selected.length > 0}
    >
      <fieldset className="space-y-1.5">
        <legend className="sr-only">{title}</legend>
        <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
          {attribute.options.map(option => (
            <label
              key={option.value}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13.5px] leading-relaxed text-zinc-700 hover:bg-zinc-50 [&_input]:h-4 [&_input]:w-4 [&_input]:accent-zinc-950"
            >
              <input
                type="checkbox"
                checked={selected.includes(option.value)}
                onChange={() => onChange(toggle(selected, option.value))}
              /><span>{option.label}</span>
              <span className="text-xs text-zinc-400">({option.productCount})</span>
            </label>
          ))}
        </div>
      </fieldset>
    </FilterAccordion>
  );
}
