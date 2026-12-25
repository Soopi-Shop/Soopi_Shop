import { useState } from 'react';
import { Link } from 'react-router-dom';
import { action, control, Notice, panel, QueryState } from '../components/CatalogControls';
import { useCatalog, useCatalogMutation } from '../hooks/useCatalog';
import type { Brand, Category, ProductPage } from '../lib/catalog';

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
  const hide = async (id: number) => {
    if (!window.confirm('Ẩn sản phẩm này? Lịch sử đơn hàng và SKU sẽ được giữ lại.')) return;
    try { await mutation.mutateAsync({ method: 'DELETE', path: `/products/${id}` }); } catch { /* Inline feedback. */ }
  };
  return <section className="space-y-5 text-left">
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Sản phẩm</h1><Link className={action} to="/admin/products/new">Thêm sản phẩm</Link></div>
    <form className={panel} onSubmit={event => { event.preventDefault(); setFilters({ ...filters, query: search.trim(), page: 0 }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Tìm tên hoặc SKU<input className={control} maxLength={150} value={search} onChange={event => setSearch(event.target.value)} /></label>
        <label>Trạng thái<select className={control} value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value, page: 0 })}>
          <option value="">Tất cả, gồm bản ghi đã ẩn</option><option value="ACTIVE">Đang bán</option><option value="OUT_OF_STOCK">Hết hàng</option><option value="INACTIVE">Đã ẩn</option>
        </select></label>
        <label>Danh mục<select className={control} value={filters.categoryId} onChange={event => setFilters({ ...filters, categoryId: event.target.value, page: 0 })}>
          <option value="">Tất cả danh mục</option>{categories.data?.map(item => <option key={item.id} value={item.id}>{item.name}{!item.active && ' (đã ẩn)'}</option>)}
        </select></label>
        <label>Thương hiệu<select className={control} value={filters.brandId} onChange={event => setFilters({ ...filters, brandId: event.target.value, page: 0 })}>
          <option value="">Tất cả thương hiệu</option>{brands.data?.map(item => <option key={item.id} value={item.id}>{item.name}{!item.active && ' (đã ẩn)'}</option>)}
        </select></label>
      </div><button className={action}>Tìm kiếm</button>
    </form>
    <Notice error={mutation.error || categories.error || brands.error} />
    <QueryState query={products}>
      <div className={panel}>
        <p>{products.data?.totalElements} sản phẩm</p>
        {!products.data?.items.length && <p>Không tìm thấy sản phẩm phù hợp.</p>}
        <ul className="divide-y divide-gray-200">{products.data?.items.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <strong>{item.name}</strong>
            <div className="mt-1">
              <span
                className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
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
          </div>
          <div className="flex gap-2"><Link className={action} to={`/admin/products/${item.id}`}>Chi tiết / Sửa</Link><button className={action} disabled={mutation.isPending || item.status === 'INACTIVE'} onClick={() => { void hide(item.id); }}>Ẩn</button></div>
        </li>)}</ul>
        <nav className="flex flex-wrap items-center gap-3" aria-label="Phân trang sản phẩm">
          <button className={action} disabled={!filters.page || products.isFetching} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Trang trước</button>
          <span>Trang {filters.page + 1} / {Math.max(1, products.data?.totalPages ?? 0)}</span>
          <button className={action} disabled={filters.page + 1 >= (products.data?.totalPages ?? 0) || products.isFetching} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Trang sau</button>
        </nav>
      </div>
    </QueryState>
  </section>;
}
