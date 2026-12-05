import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { action, Notice, panel, QueryState, RecordForm } from '../components/CatalogControls';
import { useCatalog, useCatalogMutation } from '../hooks/useCatalog';
import type { Field, Values } from '../components/CatalogControls';
import type { Attribute, Brand, Category } from '../lib/catalog';

export function AdminCatalogReference({ kind }: { kind: 'categories' | 'brands' | 'attributes' }) {
  const { categoryId } = useParams();
  const path = kind === 'attributes' ? `/categories/${categoryId}/attributes` : `/${kind}`;
  const records = useCatalog<(Category | Brand | Attribute)[]>(path);
  const categories = useCatalog<Category[]>('/categories');
  const mutation = useCatalogMutation();
  const [selected, setSelected] = useState<(Category | Brand | Attribute) | null>(null);
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState(false);
  const title = kind === 'categories' ? 'Danh mục' : kind === 'brands' ? 'Thương hiệu' : 'Khuôn mẫu thông số';
  const defaults: Values = kind === 'categories' ? { parentId: null, name: '', slug: '', description: '', active: true } :
    kind === 'brands' ? { name: '', slug: '', logoUrl: '', active: true } : { name: '', code: '', unit: '', dataType: 'TEXT', filterable: true, displayOrder: 0 };
  const fields: Field[] = [
    { name: 'name', label: 'Tên', required: true, maxLength: 150 },
    ...(kind === 'attributes' ? [
      { name: 'code', label: 'Mã thông số', required: true, maxLength: 100, pattern: '[a-z][a-z0-9_]*' },
      { name: 'unit', label: 'Đơn vị', maxLength: 50 },
      { name: 'dataType', label: 'Kiểu dữ liệu', type: 'select' as const, options: ['TEXT', 'NUMBER', 'BOOLEAN'].map(value => ({ value, label: value })) },
      { name: 'filterable', label: 'Cho phép lọc', type: 'checkbox' as const },
      { name: 'displayOrder', label: 'Thứ tự', type: 'number' as const, required: true, min: 0 },
    ] : [
      { name: 'slug', label: 'Đường dẫn (slug)', required: true, maxLength: 150, pattern: '[a-z0-9]+(-[a-z0-9]+)*' },
      { name: 'active', label: 'Đang hoạt động', type: 'checkbox' as const },
      ...(kind === 'categories' ? [
        { name: 'parentId', label: 'Danh mục cha', type: 'select' as const, nullable: true, options: [{ value: '', label: 'Không có' },
          ...(categories.data ?? []).filter(item => item.id !== selected?.id).map(item => ({ value: item.id, label: item.name }))] },
        { name: 'description', label: 'Mô tả', type: 'textarea' as const, maxLength: 10000 },
      ] : [{ name: 'logoUrl', label: 'Địa chỉ logo HTTPS', type: 'url' as const, nullable: true, maxLength: 2000 }]),
    ]),
  ];
  const reset = () => { setSelected(null); setRevision(value => value + 1); mutation.reset(); setSaved(false); };
  const save = async (data: Values) => {
    setSaved(false);
    try {
      await mutation.mutateAsync({ method: selected ? 'PUT' : 'POST', path: selected ? `${path}/${selected.id}` : path, data });
      setSelected(null); setRevision(value => value + 1); setSaved(true);
    } catch { /* Mutation error is rendered below. */ }
  };
  const hide = async (id: number) => {
    if (!window.confirm(kind === 'attributes' ? 'Xóa thông số này? Chỉ xóa được khi chưa có sản phẩm sử dụng.' : 'Ẩn bản ghi này? Bạn có thể mở lại bằng cách chỉnh sửa.')) return;
    try { await mutation.mutateAsync({ method: 'DELETE', path: `${path}/${id}` }); reset(); setSaved(true); } catch { /* Inline feedback. */ }
  };
  return <section className="space-y-5 text-left">
    <h1 className="text-2xl font-bold">{title}</h1>
    {kind === 'attributes' && <Link className={action} to="/admin/categories">Về danh mục</Link>}
    <Notice error={mutation.error || (kind === 'categories' ? categories.error : null)} />
    {saved && <p role="status">Đã lưu thay đổi.</p>}
    <QueryState query={records}>
      <div className={panel}>
        <button className={action} onClick={reset} disabled={mutation.isPending}>Thêm mới</button>
        {records.data?.length === 0 && <p>Chưa có dữ liệu.</p>}
        <ul className="divide-y divide-gray-200">{records.data?.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div><strong>{item.name}</strong><p>{'slug' in item ? item.slug : `${item.code} · ${item.dataType}`}</p>
            {'active' in item && <p>{item.active ? 'Đang hoạt động' : 'Đã ẩn'}</p>}</div>
          <div className="flex flex-wrap gap-2">
            {kind === 'categories' && <Link className={action} to={`/admin/categories/${item.id}/attributes`}>Thông số</Link>}
            <button className={action} disabled={mutation.isPending} onClick={() => { setSelected(item); setRevision(value => value + 1); setSaved(false); mutation.reset(); }}>Sửa</button>
            <button className={action} disabled={mutation.isPending} onClick={() => { void hide(item.id); }}>{kind === 'attributes' ? 'Xóa' : 'Ẩn'}</button>
          </div>
        </li>)}</ul>
      </div>
    </QueryState>
    <RecordForm key={`${path}-${revision}`} title={selected ? `Sửa ${title.toLowerCase()}` : `Thêm ${title.toLowerCase()}`}
      fields={fields} initial={selected ? { ...selected } as unknown as Values : defaults} busy={mutation.isPending} onSave={data => { void save(data); }} />
  </section>;
}
