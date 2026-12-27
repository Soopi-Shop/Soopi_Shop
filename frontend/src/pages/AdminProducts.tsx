import { useState } from 'react';
import { Link } from 'react-router-dom';
import { action, control, Notice, panel, primaryAction, QueryState } from '../components/CatalogControls';
import { Combobox } from '../components/Combobox';
import type { ComboboxOption } from '../components/Combobox';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useCatalog, useCatalogMutation } from '../hooks/useCatalog';
import type { Brand, Category, Product, ProductPage } from '../lib/catalog';
import { formatCategoryName, getCategoryProductFallback, resolveProductImage } from '../lib/catalogMedia';
import { showToast } from '../lib/toast';

const filterLabel = 'flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-zinc-600';

const STATUS_FILTER_OPTIONS: ComboboxOption[] = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'ACTIVE', label: 'Đang bán' },
  { value: 'OUT_OF_STOCK', label: 'Hết hàng' },
  { value: 'INACTIVE', label: 'Đã ẩn' },
];

function ProductThumb({ primaryImageUrl, hint }: { primaryImageUrl?: string | null; hint: string }) {
  const resolved = resolveProductImage(primaryImageUrl, hint);
  const fallback = getCategoryProductFallback(hint);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = failedSrc === resolved ? fallback : resolved;

  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      className="h-14 w-14 shrink-0 rounded-xl border border-zinc-200 bg-zinc-100 object-contain sm:h-16 sm:w-16"
      onError={() => {
        if (src !== fallback && failedSrc !== resolved) {
          setFailedSrc(resolved);
        }
      }}
    />
  );
}

export function AdminProducts() {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ query: '', categoryId: '', brandId: '', status: '', page: 0 });
  const params = new URLSearchParams(Object.entries(filters).map(([key, value]) => [key, String(value)]));
  if (!filters.categoryId) params.delete('categoryId');
  if (!filters.brandId) params.delete('brandId');
  const products = useCatalog<ProductPage>(`/products?${params}`);
  const categories = useCatalog<Category[]>('/categories');
  const brands = useCatalog<Brand[]>('/brands');
  const mutation = useCatalogMutation();
  const [confirmHide, setConfirmHide] = useState<Product | null>(null);

  const categoryById = new Map((categories.data ?? []).map(item => [item.id, item]));
  const brandById = new Map((brands.data ?? []).map(item => [item.id, item]));
  const categoryOptions: ComboboxOption[] = [
    { value: '', label: 'Tất cả danh mục' },
    ...(categories.data?.map(item => ({
      value: String(item.id),
      label: `${item.name}${!item.active ? ' (đã ẩn)' : ''}`,
    })) ?? []),
  ];
  const brandOptions: ComboboxOption[] = [
    { value: '', label: 'Tất cả thương hiệu' },
    ...(brands.data?.map(item => ({
      value: String(item.id),
      label: `${item.name}${!item.active ? ' (đã ẩn)' : ''}`,
    })) ?? []),
  ];

  const toggleVisibility = async (item: Product) => {
    if (item.status !== 'INACTIVE') {
      mutation.reset();
      setConfirmHide(item);
      return;
    }
    try {
      await mutation.mutateAsync({
        method: 'PUT',
        path: `/products/${item.id}`,
        data: {
          categoryId: item.categoryId,
          brandId: item.brandId,
          name: item.name,
          slug: item.slug,
          description: item.description,
          warrantyMonths: item.warrantyMonths,
          conditionType: item.conditionType,
          status: 'ACTIVE',
        },
      });
      showToast({ kind: 'success', text: `Đã hiện lại ${item.name}.` });
    } catch { /* Inline feedback. */ }
  };

  const cancelHide = () => {
    if (mutation.isPending) return;
    mutation.reset();
    setConfirmHide(null);
  };

  const handleConfirmHide = async () => {
    if (!confirmHide || mutation.isPending) return;
    try {
      const name = confirmHide.name;
      await mutation.mutateAsync({ method: 'DELETE', path: `/products/${confirmHide.id}` });
      setConfirmHide(null);
      showToast({ kind: 'success', text: `Đã ẩn ${name}.` });
    } catch { /* Shown inside ConfirmDialog. */ }
  };

  return <section className="mx-auto w-full min-w-0 max-w-7xl space-y-5 text-left text-zinc-950">
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
      <h1 className="m-0! text-2xl! font-extrabold! tracking-tight! text-zinc-950!">Quản lý sản phẩm</h1>
      <Link className={primaryAction} to="/admin/products/new">Thêm sản phẩm</Link>
    </div>
    <form className="rounded-2xl border border-zinc-200/80 bg-white p-3.5" onSubmit={event => { event.preventDefault(); setFilters({ ...filters, query: search.trim(), page: 0 }); }}>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.15fr)_auto]">
        <label className={filterLabel}>Tìm tên hoặc SKU<input className={control} maxLength={150} placeholder="Ví dụ: RTX 4090" value={search} onChange={event => setSearch(event.target.value)} /></label>
        <Combobox
          label="Trạng thái"
          labelClassName="text-xs font-semibold text-zinc-600"
          value={filters.status}
          onChange={nextValue => setFilters({ ...filters, status: nextValue, page: 0 })}
          options={STATUS_FILTER_OPTIONS}
        />
        <Combobox
          label="Danh mục"
          labelClassName="text-xs font-semibold text-zinc-600"
          searchable
          value={filters.categoryId}
          onChange={nextValue => setFilters({ ...filters, categoryId: nextValue, page: 0 })}
          options={categoryOptions}
        />
        <Combobox
          label="Thương hiệu"
          labelClassName="text-xs font-semibold text-zinc-600"
          searchable
          value={filters.brandId}
          onChange={nextValue => setFilters({ ...filters, brandId: nextValue, page: 0 })}
          options={brandOptions}
        />
        <button type="submit" className={`${action} justify-self-start`}>Tìm kiếm</button>
      </div>
    </form>
    <Notice error={(confirmHide ? null : mutation.error) || categories.error || brands.error} />
    <QueryState query={products}>
      <div className={panel}>
        <p className="text-sm tabular-nums text-zinc-600">{products.data?.totalElements} sản phẩm</p>
        {!products.data?.items.length && <p className="text-sm text-zinc-500">Không tìm thấy sản phẩm phù hợp.</p>}
        <ul className="divide-y divide-zinc-100">{products.data?.items.map(item => {
          const category = categoryById.get(item.categoryId);
          const brand = brandById.get(item.brandId);
          const isVisible = item.status !== 'INACTIVE';
          const metaParts = [
            brand?.name,
            category ? formatCategoryName(category.name) : undefined,
          ].filter(Boolean);
          const imageHint = `${category?.name ?? ''} ${item.name}`.trim();
          const visibilityWarnings: string[] = [];
          if (isVisible) {
            if (categories.data && category && category.active === false) {
              visibilityWarnings.push('Khách chưa thấy: danh mục đang ẩn');
            }
            if (brands.data && brand && brand.active === false) {
              visibilityWarnings.push('Khách chưa thấy: thương hiệu đang ẩn');
            }
          }

          return <li key={item.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <Link
              to={`/admin/products/${item.id}`}
              className="group flex min-w-0 flex-1 items-start gap-3 rounded-xl p-1.5 transition hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
            >
              <ProductThumb primaryImageUrl={item.primaryImageUrl} hint={imageHint} />
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold text-zinc-900 transition group-hover:text-zinc-950 group-hover:underline">{item.name}</p>
                {metaParts.length > 0 && (
                  <p className="mt-0.5 break-words text-xs text-zinc-500">{metaParts.join(' · ')}</p>
                )}
                <div className="mt-1.5">
                  <span
                    className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                      item.status === 'ACTIVE'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : item.status === 'OUT_OF_STOCK'
                          ? 'border-red-200 bg-red-50 text-red-700'
                          : 'border-zinc-200 bg-zinc-100 text-zinc-600'
                    }`}
                  >
                    {item.status === 'INACTIVE' ? 'Đã ẩn' : item.status === 'OUT_OF_STOCK' ? 'Hết hàng' : 'Đang bán'}
                  </span>
                </div>
                {visibilityWarnings.map(warning => (
                  <p key={warning} className="mt-1 text-xs font-medium text-red-600">{warning}</p>
                ))}
              </div>
            </Link>
            <div className="flex shrink-0 items-center justify-end gap-2.5 sm:justify-start">
              <span className="text-xs font-medium text-zinc-600">{isVisible ? 'Hiện với khách' : 'Đang ẩn'}</span>
              <button
                type="button"
                role="switch"
                aria-checked={isVisible}
                aria-label={`Hiện ${item.name} với khách hàng`}
                disabled={mutation.isPending}
                onClick={() => { void toggleVisibility(item); }}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 ${
                  isVisible ? 'bg-zinc-950' : 'bg-zinc-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                    isVisible ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </li>;
        })}</ul>
        <nav className="flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-600" aria-label="Phân trang sản phẩm">
          <button type="button" className={action} disabled={!filters.page || products.isFetching} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Trang trước</button>
          <span className="tabular-nums">Trang {filters.page + 1} / {Math.max(1, products.data?.totalPages ?? 0)}</span>
          <button type="button" className={action} disabled={filters.page + 1 >= (products.data?.totalPages ?? 0) || products.isFetching} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Trang sau</button>
        </nav>
      </div>
    </QueryState>
    {confirmHide && (
      <ConfirmDialog
        title="Ẩn sản phẩm?"
        message={`"${confirmHide.name}" sẽ không còn hiện với khách hàng. Lịch sử đơn hàng và SKU được giữ lại.`}
        confirmLabel="Ẩn sản phẩm"
        pending={mutation.isPending}
        error={mutation.error}
        onConfirm={handleConfirmHide}
        onCancel={cancelHide}
      />
    )}
  </section>;
}
