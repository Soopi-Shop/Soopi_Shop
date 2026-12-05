import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { action, control, Notice, panel, QueryState, RecordForm } from '../components/CatalogControls';
import { useCatalog, useCatalogMutation } from '../hooks/useCatalog';
import type { Field, Values } from '../components/CatalogControls';
import type { Attribute, Brand, Category, Image, Product, ProductDetail, Specification, Variant } from '../lib/catalog';

export function AdminProductEditor() {
  const { id } = useParams();
  const isNew = !id;
  const detail = useCatalog<ProductDetail>(id ? `/products/${id}` : null);
  const categories = useCatalog<Category[]>('/categories');
  const brands = useCatalog<Brand[]>('/brands');
  const mutation = useCatalogMutation();
  const navigate = useNavigate();
  const [saved, setSaved] = useState(false);
  const product = detail.data?.product;
  const fields: Field[] = [
    { name: 'name', label: 'Tên sản phẩm', required: true, maxLength: 255 },
    { name: 'slug', label: 'Đường dẫn (slug)', required: true, maxLength: 255, pattern: '[a-z0-9]+(-[a-z0-9]+)*' },
    { name: 'categoryId', label: 'Danh mục', type: 'select', required: true, options: [{ value: '', label: 'Chọn danh mục' }, ...(categories.data ?? []).map(item => ({ value: item.id, label: item.name + (item.active ? '' : ' (đã ẩn)') }))] },
    { name: 'brandId', label: 'Thương hiệu', type: 'select', required: true, options: [{ value: '', label: 'Chọn thương hiệu' }, ...(brands.data ?? []).map(item => ({ value: item.id, label: item.name + (item.active ? '' : ' (đã ẩn)') }))] },
    { name: 'warrantyMonths', label: 'Bảo hành (tháng)', type: 'number', min: 0, required: true },
    { name: 'conditionType', label: 'Tình trạng', type: 'select', options: [{ value: 'NEW_FULLBOX', label: 'Mới nguyên hộp' }, { value: 'TRAY', label: 'Tray' }] },
    { name: 'status', label: 'Hiển thị', type: 'select', options: [{ value: 'ACTIVE', label: 'Đang bán' }, { value: 'OUT_OF_STOCK', label: 'Hết hàng' }, { value: 'INACTIVE', label: 'Đã ẩn' }] },
    { name: 'description', label: 'Mô tả', type: 'textarea', maxLength: 50000 },
  ];
  const save = async (values: Values) => {
    setSaved(false);
    try {
      const result = await mutation.mutateAsync({ method: isNew ? 'POST' : 'PUT', path: isNew ? '/products' : `/products/${id}`, data: values }) as Product;
      setSaved(true);
      if (isNew) navigate(`/admin/products/${result.id}`, { replace: true });
    } catch { /* Inline feedback. */ }
  };
  const form = <RecordForm key={id ?? 'new'} title={isNew ? 'Thêm sản phẩm' : 'Thông tin sản phẩm'} fields={fields}
    initial={product ? { ...product } : { name: '', slug: '', categoryId: 0, brandId: 0, warrantyMonths: 36, conditionType: 'NEW_FULLBOX', status: 'INACTIVE', description: '' }}
    busy={mutation.isPending || categories.isPending || brands.isPending} onSave={values => { void save(values); }} />;
  return <section className="space-y-5 text-left">
    <Link className={action} to="/admin/products">Về danh sách sản phẩm</Link>
    <Notice error={mutation.error || categories.error || brands.error} />
    {saved && <p role="status">Đã lưu sản phẩm.</p>}
    {isNew ? form : <QueryState query={detail}>{product && <>
      {form}
      <VariantEditor key={`variants-${product.id}`} productId={product.id} variants={detail.data!.variants} />
      <SpecificationEditor key={`spec-${product.id}-${product.categoryId}`} productId={product.id} categoryId={product.categoryId} variants={detail.data!.variants} initial={detail.data!.specifications} />
      <ImageEditor key={`img-${product.id}`} productId={product.id} variants={detail.data!.variants} initial={detail.data!.images} />
    </>}</QueryState>}
  </section>;
}

function VariantEditor({ productId, variants }: { productId: number; variants: Variant[] }) {
  const mutation = useCatalogMutation();
  const [selected, setSelected] = useState<Variant | null>(null);
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState(false);
  const fields: Field[] = [
    { name: 'sku', label: 'Mã SKU', required: true, maxLength: 100, pattern: '[A-Za-z0-9][A-Za-z0-9._-]*' },
    { name: 'variantName', label: 'Tên biến thể', required: true, maxLength: 255 },
    { name: 'listPrice', label: 'Giá niêm yết (VNĐ)', type: 'number', required: true, min: 0, step: '0.01' },
    { name: 'salePrice', label: 'Giá bán (VNĐ)', type: 'number', required: true, min: 0, step: '0.01' },
    { name: 'lowStockThreshold', label: 'Ngưỡng cảnh báo tồn kho', type: 'number', required: true, min: 0 },
    { name: 'active', label: 'SKU hoạt động', type: 'checkbox' },
  ];
  const reset = () => { setSelected(null); setRevision(value => value + 1); };
  const save = async (data: Values) => {
    setSaved(false);
    try { await mutation.mutateAsync({ method: selected ? 'PUT' : 'POST', path: `/products/${productId}/variants${selected ? `/${selected.id}` : ''}`, data }); reset(); setSaved(true); } catch { /* Inline feedback. */ }
  };
  const hide = async (variant: Variant) => {
    if (!window.confirm(`Ẩn SKU ${variant.sku}? Lịch sử đơn hàng và tồn kho vẫn được giữ lại.`)) return;
    try { await mutation.mutateAsync({ method: 'DELETE', path: `/products/${productId}/variants/${variant.id}` }); reset(); setSaved(true); } catch { /* Inline feedback. */ }
  };
  return <section className={panel}>
    <h2 className="text-xl font-semibold">Biến thể / SKU</h2>
    <p>Tồn kho chỉ đọc tại đây. SKU mới bắt đầu với tồn kho 0; nhập hàng qua chức năng quản lý kho.</p>
    <Notice error={mutation.error} />{saved && <p role="status">Đã lưu SKU.</p>}
    <ul>{variants.map(variant => <li key={variant.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 py-3">
      <div><strong>{variant.sku} — {variant.variantName}</strong><p>{Number(variant.salePrice).toLocaleString('vi-VN')} VNĐ · Tồn: {variant.stockQuantity} · {variant.active ? 'Hoạt động' : 'Đã ẩn'}</p></div>
      <div className="flex gap-2"><button className={action} disabled={mutation.isPending} onClick={() => { setSelected(variant); setRevision(value => value + 1); setSaved(false); mutation.reset(); }}>Sửa SKU</button>
        <button className={action} disabled={mutation.isPending || !variant.active} onClick={() => { void hide(variant); }}>Ẩn SKU</button></div>
    </li>)}</ul>
    <button className={action} disabled={mutation.isPending} onClick={reset}>Thêm SKU mới</button>
    <RecordForm key={revision} title={selected ? 'Sửa SKU' : 'Thêm SKU'} fields={fields}
      initial={selected ? { ...selected } : { sku: '', variantName: '', listPrice: 0, salePrice: 0, lowStockThreshold: 5, active: true }} busy={mutation.isPending} onSave={data => { void save(data); }} />
  </section>;
}

function VariantSelect({ value, variants, onChange }: { value: number | null; variants: Variant[]; onChange: (id: number | null) => void }) {
  return <select className={control} value={value ?? ''} onChange={event => onChange(event.target.value ? Number(event.target.value) : null)}>
    <option value="">Toàn sản phẩm</option>{variants.map(variant => <option key={variant.id} value={variant.id}>{variant.sku}{!variant.active && ' (đã ẩn)'}</option>)}
  </select>;
}

function SpecificationEditor({ productId, categoryId, variants, initial }: { productId: number; categoryId: number; variants: Variant[]; initial: Specification[] }) {
  const attributes = useCatalog<Attribute[]>(`/categories/${categoryId}/attributes`);
  const [items, setItems] = useState(initial);
  const mutation = useCatalogMutation();
  const [saved, setSaved] = useState(false);
  const update = (index: number, values: Partial<Specification>) => { setSaved(false); setItems(items.map((item, i) => i === index ? { ...item, ...values } : item)); };
  return <form className={panel} aria-label="Thông số kỹ thuật" onSubmit={event => {
    event.preventDefault(); setSaved(false); mutation.mutate({ method: 'PUT', path: `/products/${productId}/specifications`, data: { items } }, { onSuccess: () => setSaved(true) });
  }}>
    <h2 className="text-xl font-semibold">Thông số kỹ thuật</h2>
    <Notice error={mutation.error} />{saved && <p role="status">Đã lưu thông số.</p>}
    <QueryState query={attributes}><fieldset disabled={mutation.isPending} className="space-y-3">
      {items.map((item, index) => {
        const attribute = attributes.data?.find(value => value.id === item.specAttributeId);
        return <div key={index} className="grid items-end gap-3 rounded border border-gray-200 p-3 sm:grid-cols-2">
          <label>Thuộc tính<select className={control} value={item.specAttributeId || ''} required onChange={event => update(index, { specAttributeId: Number(event.target.value), valueText: '' })}>
            <option value="">Chọn thông số</option>{attributes.data?.map(value => <option key={value.id} value={value.id}>{value.name} ({value.dataType}) {value.unit}</option>)}
          </select></label>
          <label>Áp dụng cho<VariantSelect value={item.variantId} variants={variants} onChange={variantId => update(index, { variantId })} /></label>
          <label>Giá trị{attribute?.dataType === 'BOOLEAN' ? <select className={control} required value={item.valueText} onChange={event => update(index, { valueText: event.target.value })}>
            <option value="">Chọn giá trị</option><option value="true">Có</option><option value="false">Không</option>
          </select> : <input className={control} type={attribute?.dataType === 'NUMBER' ? 'number' : 'text'} step="0.0001" required maxLength={4000} value={item.valueText} onChange={event => update(index, { valueText: event.target.value })} />}</label>
          <button className={action} type="button" onClick={() => setItems(items.filter((_, i) => i !== index))}>Bỏ thông số</button>
        </div>;
      })}
      {!attributes.data?.length && <p>Danh mục chưa có khuôn mẫu thông số. <Link className="underline" to={`/admin/categories/${categoryId}/attributes`}>Thiết lập thông số</Link></p>}
      <div className="flex flex-wrap gap-3"><button className={action} type="button" disabled={!attributes.data?.length || items.length >= 500} onClick={() => setItems([...items, { variantId: null, specAttributeId: 0, valueText: '' }])}>Thêm thông số</button>
        <button className={action}>Lưu thông số</button></div>
    </fieldset></QueryState>
  </form>;
}

function ImageEditor({ productId, variants, initial }: { productId: number; variants: Variant[]; initial: Image[] }) {
  const [items, setItems] = useState(initial);
  const mutation = useCatalogMutation();
  const [saved, setSaved] = useState(false);
  const update = (index: number, values: Partial<Image>) => { setSaved(false); setItems(items.map((item, i) => i === index ? { ...item, ...values } : item)); };
  return <form className={panel} aria-label="Ảnh sản phẩm" onSubmit={event => {
    event.preventDefault(); setSaved(false); mutation.mutate({ method: 'PUT', path: `/products/${productId}/images`, data: { items } }, { onSuccess: () => setSaved(true) });
  }}>
    <h2 className="text-xl font-semibold">Ảnh sản phẩm</h2><p>Nhập đường dẫn HTTPS và chọn một ảnh đại diện.</p>
    <Notice error={mutation.error} />{saved && <p role="status">Đã lưu ảnh.</p>}
    <fieldset disabled={mutation.isPending} className="space-y-3">
      {items.map((item, index) => <div key={index} className="grid items-end gap-3 rounded border border-gray-200 p-3 sm:grid-cols-2">
        <label>Địa chỉ ảnh<input className={control} type="url" pattern="https://.*" maxLength={2000} required value={item.imageUrl} onChange={event => update(index, { imageUrl: event.target.value })} /></label>
        <label>Áp dụng cho<VariantSelect value={item.variantId} variants={variants} onChange={variantId => update(index, { variantId })} /></label>
        <label>Thứ tự<input className={control} type="number" min={0} required value={item.sortOrder} onChange={event => update(index, { sortOrder: Number(event.target.value) })} /></label>
        <label className="flex items-center gap-2"><input type="radio" name="primary-image" checked={item.primaryImage} onChange={() => setItems(items.map((value, i) => ({ ...value, primaryImage: i === index })))} />Ảnh đại diện</label>
        <button className={action} type="button" onClick={() => {
          const remaining = items.filter((_, i) => i !== index);
          if (remaining.length && !remaining.some(value => value.primaryImage)) remaining[0] = { ...remaining[0], primaryImage: true };
          setItems(remaining);
        }}>Bỏ ảnh</button>
      </div>)}
      <div className="flex flex-wrap gap-3"><button className={action} type="button" disabled={items.length >= 50} onClick={() => setItems([...items, { variantId: null, imageUrl: '', primaryImage: !items.length, sortOrder: items.length }])}>Thêm ảnh</button><button className={action}>Lưu ảnh</button></div>
    </fieldset>
  </form>;
}
