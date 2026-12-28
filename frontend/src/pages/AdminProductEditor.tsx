import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { action, control, fieldLabel, Notice, panel, primaryAction, QueryState, RecordForm } from '../components/CatalogControls';
import { Combobox } from '../components/Combobox';
import type { ComboboxOption } from '../components/Combobox';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ImageUploadBox } from '../components/ImageUploadBox';
import { InfoHint } from '../components/InfoHint';
import { ProductPreview } from '../components/ProductPreview';
import type { VariantDraft } from '../components/ProductPreview';
import { useAuthContext } from '../hooks/useAuthContext';
import { useCatalog, useCatalogMutation } from '../hooks/useCatalog';
import { uploadCatalogImages } from '../lib/catalog';
import { addImage, canMoveImage, changeImageVariant, moveImage, normalizeImages, removeImage, setPrimaryImage } from '../lib/imageOrder';
import { formatPrice } from '../lib/productSearch';
import { showToast } from '../lib/toast';
import type { Field, Values } from '../components/CatalogControls';
import type { Attribute, Brand, Category, Image, Product, ProductDetail, Specification, Variant } from '../lib/catalog';

const sectionHeading = 'mt-0! mx-0! mb-4! text-lg! font-bold! tracking-tight! text-zinc-950!';
const inlineHeading = 'm-0! text-lg! font-bold! tracking-tight! text-zinc-950!';
const rowAction = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
const nestedFormPanel = 'space-y-4 rounded-2xl bg-zinc-50/60 p-5 text-left text-zinc-950';
const pill = 'rounded-full border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-zinc-900';
const pillActive = 'rounded-full border border-zinc-950 bg-zinc-950 px-3.5 py-1.5 text-xs font-semibold text-white transition';

const BOOLEAN_SPEC_OPTIONS: ComboboxOption[] = [
  { value: '', label: 'Chọn giá trị' },
  { value: 'true', label: 'Có' },
  { value: 'false', label: 'Không' },
];

export function AdminProductEditor() {
  const { id } = useParams();
  const isNew = !id;
  const scopeKey = id ?? 'new';
  const detail = useCatalog<ProductDetail>(id ? `/products/${id}` : null);
  const categories = useCatalog<Category[]>('/categories');
  const brands = useCatalog<Brand[]>('/brands');
  const product = detail.data?.product;
  const specsScopeKey = `${scopeKey}-${product?.categoryId ?? ''}`;
  const attributes = useCatalog<Attribute[]>(product ? `/categories/${product.categoryId}/attributes` : null);
  const mutation = useCatalogMutation();
  const navigate = useNavigate();

  const [modeState, setModeState] = useState<{ scope: string; mode: 'edit' | 'preview' }>({ scope: scopeKey, mode: 'edit' });
  const [productDraftState, setProductDraftState] = useState<{ scope: string; values: Values | null }>({ scope: scopeKey, values: null });
  const [variantDraftState, setVariantDraftState] = useState<{ scope: string; draft: VariantDraft | null }>({ scope: scopeKey, draft: null });
  const [specsDraftState, setSpecsDraftState] = useState<{ scope: string; items: Specification[] | null }>({ scope: specsScopeKey, items: null });
  const [imagesDraftState, setImagesDraftState] = useState<{ scope: string; items: Image[] | null }>({ scope: scopeKey, items: null });

  const mode = !isNew && modeState.scope === scopeKey ? modeState.mode : 'edit';
  const draftProduct = productDraftState.scope === scopeKey ? productDraftState.values : null;
  const draftVariant = variantDraftState.scope === scopeKey ? variantDraftState.draft : null;
  const draftSpecs = specsDraftState.scope === specsScopeKey ? specsDraftState.items : null;
  const draftImages = imagesDraftState.scope === scopeKey ? imagesDraftState.items : null;

  const pageTitle = isNew ? 'Thêm sản phẩm' : (product?.name || 'Sửa sản phẩm');
  const fields: Field[] = [
    { name: 'name', label: 'Tên sản phẩm', required: true, maxLength: 255 },
    { name: 'slug', label: 'Đường dẫn', required: true, maxLength: 255, pattern: '[a-z0-9]+(-[a-z0-9]+)*' },
    { name: 'categoryId', label: 'Danh mục', type: 'select', required: true, options: [{ value: '', label: 'Chọn danh mục' }, ...(categories.data ?? []).map(item => ({ value: item.id, label: item.name + (item.active ? '' : ' (đã ẩn)') }))] },
    { name: 'brandId', label: 'Thương hiệu', type: 'select', required: true, options: [{ value: '', label: 'Chọn thương hiệu' }, ...(brands.data ?? []).map(item => ({ value: item.id, label: item.name + (item.active ? '' : ' (đã ẩn)') }))] },
    { name: 'warrantyMonths', label: 'Bảo hành (tháng)', type: 'number', min: 0, required: true },
    { name: 'conditionType', label: 'Tình trạng', type: 'select', options: [{ value: 'NEW_FULLBOX', label: 'Mới nguyên hộp' }, { value: 'TRAY', label: 'Hàng tray' }] },
    { name: 'status', label: 'Hiển thị', type: 'select', options: [{ value: 'ACTIVE', label: 'Đang bán' }, { value: 'OUT_OF_STOCK', label: 'Hết hàng' }, { value: 'INACTIVE', label: 'Đã ẩn' }] },
    { name: 'description', label: 'Mô tả', type: 'textarea', maxLength: 50000 },
  ];
  const save = async (values: Values) => {
    try {
      const result = await mutation.mutateAsync({ method: isNew ? 'POST' : 'PUT', path: isNew ? '/products' : `/products/${id}`, data: values }) as Product;
      showToast({ kind: 'success', text: 'Đã lưu sản phẩm.' });
      setProductDraftState({ scope: scopeKey, values: null });
      if (isNew) navigate(`/admin/products/${result.id}`, { replace: true });
    } catch { /* Inline feedback. */ }
  };

  const productDirty = Boolean(
    product && draftProduct && (
      String(draftProduct.name ?? '') !== product.name
      || String(draftProduct.slug ?? '') !== product.slug
      || Number(draftProduct.categoryId) !== product.categoryId
      || Number(draftProduct.brandId) !== product.brandId
      || Number(draftProduct.warrantyMonths) !== product.warrantyMonths
      || String(draftProduct.conditionType ?? '') !== product.conditionType
      || String(draftProduct.status ?? '') !== product.status
      || String(draftProduct.description ?? '') !== (product.description ?? '')
    ),
  );
  const variantDirty = Boolean(
    draftVariant && detail.data && (() => {
      const original = detail.data.variants.find(item => item.id === draftVariant.id);
      if (!original) return false;
      const values = draftVariant.values;
      return (
        String(values.sku ?? '') !== original.sku
        || String(values.variantName ?? '') !== original.variantName
        || Number(values.listPrice) !== Number(original.listPrice)
        || Number(values.salePrice) !== Number(original.salePrice)
        || Number(values.lowStockThreshold) !== Number(original.lowStockThreshold)
        || Boolean(values.active) !== original.active
      );
    })(),
  );
  const specsDirty = Boolean(
    draftSpecs && detail.data && (
      draftSpecs.length !== detail.data.specifications.length
      || draftSpecs.some((item, index) => {
        const original = detail.data!.specifications[index];
        return !original
          || item.variantId !== original.variantId
          || item.specAttributeId !== original.specAttributeId
          || item.valueText !== original.valueText;
      })
    ),
  );
  const normalizedServerImages = detail.data ? normalizeImages(detail.data.images) : null;
  const imagesDirty = Boolean(
    draftImages && normalizedServerImages && (
      draftImages.length !== normalizedServerImages.length
      || draftImages.some((item, index) => {
        const original = normalizedServerImages[index];
        return !original
          || (item.variantId ?? null) !== (original.variantId ?? null)
          || item.imageUrl !== original.imageUrl
          || item.primaryImage !== original.primaryImage
          || item.sortOrder !== original.sortOrder;
      })
    ),
  );
  const hasUnsavedChanges = productDirty || variantDirty || specsDirty || imagesDirty;

  const form = <RecordForm
    key={id ?? 'new'}
    title={isNew ? 'Thêm sản phẩm' : 'Thông tin sản phẩm'}
    heading="Thông tin sản phẩm"
    fields={fields}
    initial={product ? { ...product } : { name: '', slug: '', categoryId: 0, brandId: 0, warrantyMonths: 36, conditionType: 'NEW_FULLBOX', status: 'INACTIVE', description: '' }}
    busy={mutation.isPending || categories.isPending || brands.isPending}
    onChange={isNew ? undefined : values => setProductDraftState({ scope: scopeKey, values })}
    onSave={values => { void save(values); }}
  />;

  return <section className="mx-auto w-full min-w-0 max-w-7xl space-y-5 text-left text-zinc-950">
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <h1 className="m-0! min-w-0 break-words text-2xl! font-extrabold! tracking-tight! text-zinc-950!">{pageTitle}</h1>
        {!isNew && product && (
          <div className="flex shrink-0 flex-wrap items-center gap-2" role="group" aria-label="Chế độ xem sản phẩm">
            <button
              type="button"
              aria-pressed={mode === 'edit'}
              className={mode === 'edit' ? pillActive : pill}
              onClick={() => setModeState({ scope: scopeKey, mode: 'edit' })}
            >
              Chỉnh sửa
            </button>
            <button
              type="button"
              aria-pressed={mode === 'preview'}
              className={mode === 'preview' ? pillActive : pill}
              onClick={() => setModeState({ scope: scopeKey, mode: 'preview' })}
            >
              Xem như khách hàng
            </button>
          </div>
        )}
      </div>
      <Link className={`${action} shrink-0`} to="/admin/products">Về danh sách sản phẩm</Link>
    </div>
    <Notice error={mutation.error || categories.error || brands.error} />
    {isNew ? form : <QueryState query={detail}>{product && <>
      <div className={mode === 'preview' ? 'hidden' : 'space-y-5'}>
        {form}
        <VariantEditor
          key={`variants-${product.id}`}
          productId={product.id}
          variants={detail.data!.variants}
          onDraftChange={draft => setVariantDraftState({ scope: scopeKey, draft })}
        />
        <SpecificationEditor
          key={`spec-${product.id}-${product.categoryId}`}
          productId={product.id}
          categoryId={product.categoryId}
          variants={detail.data!.variants}
          initial={detail.data!.specifications}
          hasDraft={draftSpecs !== null}
          onChange={items => setSpecsDraftState({ scope: specsScopeKey, items })}
          onSaved={() => setSpecsDraftState({ scope: specsScopeKey, items: null })}
        />
        <ImageEditor
          key={`img-${product.id}`}
          productId={product.id}
          variants={detail.data!.variants}
          initial={detail.data!.images}
          hasDraft={draftImages !== null}
          onChange={items => setImagesDraftState({ scope: scopeKey, items })}
          onSaved={() => setImagesDraftState({ scope: scopeKey, items: null })}
        />
      </div>
      {mode === 'preview' && (
        <ProductPreview
          product={product}
          variants={detail.data!.variants}
          images={detail.data!.images}
          specifications={detail.data!.specifications}
          categories={categories.data ?? []}
          brands={brands.data ?? []}
          attributes={attributes.data ?? []}
          draftProduct={draftProduct}
          draftVariant={draftVariant}
          draftImages={draftImages}
          draftSpecifications={draftSpecs}
          hasUnsavedChanges={hasUnsavedChanges}
        />
      )}
    </>}</QueryState>}
  </section>;
}

function VariantEditor({ productId, variants, onDraftChange }: {
  productId: number;
  variants: Variant[];
  onDraftChange?: (draft: VariantDraft | null) => void;
}) {
  const mutation = useCatalogMutation();
  const [selected, setSelected] = useState<Variant | null>(null);
  const [confirmHide, setConfirmHide] = useState<Variant | null>(null);
  const [revision, setRevision] = useState(0);
  const fields: Field[] = [
    { name: 'sku', label: 'Mã SKU', required: true, maxLength: 100, pattern: '[A-Za-z0-9][A-Za-z0-9._-]*' },
    { name: 'variantName', label: 'Tên biến thể', required: true, maxLength: 255 },
    { name: 'listPrice', label: 'Giá niêm yết (VNĐ)', type: 'money', required: true },
    { name: 'salePrice', label: 'Giá bán (VNĐ)', type: 'money', required: true },
    { name: 'lowStockThreshold', label: 'Ngưỡng cảnh báo tồn kho', type: 'number', required: true, min: 0 },
    { name: 'active', label: 'SKU hoạt động', type: 'checkbox' },
  ];
  const reset = () => { setSelected(null); setRevision(value => value + 1); onDraftChange?.(null); };
  const save = async (data: Values) => {
    try { await mutation.mutateAsync({ method: selected ? 'PUT' : 'POST', path: `/products/${productId}/variants${selected ? `/${selected.id}` : ''}`, data }); reset(); showToast({ kind: 'success', text: 'Đã lưu SKU.' }); } catch { /* Inline feedback. */ }
  };
  const openHideConfirm = (variant: Variant) => {
    mutation.reset();
    setConfirmHide(variant);
  };
  const cancelHide = () => {
    if (mutation.isPending) return;
    mutation.reset();
    setConfirmHide(null);
  };
  const handleConfirmHide = async () => {
    if (!confirmHide || mutation.isPending) return;
    try {
      const sku = confirmHide.sku;
      await mutation.mutateAsync({ method: 'DELETE', path: `/products/${productId}/variants/${confirmHide.id}` });
      setConfirmHide(null);
      reset();
      showToast({ kind: 'success', text: `Đã ẩn SKU ${sku}.` });
    } catch { /* Shown inside ConfirmDialog. */ }
  };
  return <section className={panel}>
    <div className="mb-4 flex items-center gap-1.5">
      <h2 className={inlineHeading}>Biến thể</h2>
      <InfoHint label="Biến thể" content="SKU mới bắt đầu với tồn kho 0. Nhập hàng ở trang Kho hàng." />
    </div>
    <Notice error={confirmHide ? null : mutation.error} />
    {variants.length > 0 && <ul className="divide-y divide-zinc-100">{variants.map(variant => <li key={variant.id} className="flex flex-wrap items-start justify-between gap-3 py-3 sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 break-words text-sm font-semibold text-zinc-900">{variant.variantName}</p>
          <span
            className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${
              variant.active
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-zinc-200 bg-zinc-100 text-zinc-600'
            }`}
          >
            {variant.active ? 'Đang bán' : 'Đã ẩn'}
          </span>
        </div>
        <p className="break-all text-xs text-zinc-500">{variant.sku}</p>
        <p className="text-sm tabular-nums text-zinc-800">{formatPrice(Number(variant.salePrice))} · Tồn kho {variant.stockQuantity}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" className={rowAction} disabled={mutation.isPending} onClick={() => { setSelected(variant); setRevision(value => value + 1); mutation.reset(); onDraftChange?.(null); }}>Sửa SKU</button>
        <button type="button" className={rowAction} disabled={mutation.isPending || !variant.active} onClick={() => { openHideConfirm(variant); }}>Ẩn SKU</button>
      </div>
    </li>)}</ul>}
    <button type="button" className={action} disabled={mutation.isPending} onClick={reset}>Thêm SKU mới</button>
    <RecordForm
      key={revision}
      title={selected ? 'Sửa SKU' : 'Thêm SKU'}
      className={nestedFormPanel}
      fields={fields}
      initial={selected ? { ...selected } : { sku: '', variantName: '', listPrice: 0, salePrice: 0, lowStockThreshold: 5, active: true }}
      busy={mutation.isPending}
      onChange={selected ? values => onDraftChange?.({ id: selected.id, values }) : undefined}
      onSave={data => { void save(data); }}
    />
    {confirmHide && (
      <ConfirmDialog
        title="Ẩn SKU?"
        message={`SKU ${confirmHide.sku} sẽ không còn hiện với khách hàng. Lịch sử đơn hàng và tồn kho được giữ lại.`}
        confirmLabel="Ẩn SKU"
        pending={mutation.isPending}
        error={mutation.error}
        onConfirm={handleConfirmHide}
        onCancel={cancelHide}
      />
    )}
  </section>;
}

function VariantSelect({
  label,
  value,
  variants,
  disabled,
  onChange,
}: {
  label: string;
  value: number | null;
  variants: Variant[];
  disabled?: boolean;
  onChange: (id: number | null) => void;
}) {
  const options: ComboboxOption[] = [
    { value: '', label: 'Toàn sản phẩm' },
    ...variants.map(variant => ({
      value: String(variant.id),
      label: `${variant.sku}${!variant.active ? ' (đã ẩn)' : ''}`,
    })),
  ];
  return (
    <Combobox
      label={label}
      labelClassName="text-sm font-medium text-zinc-700"
      value={value == null ? '' : String(value)}
      disabled={disabled}
      onChange={nextValue => onChange(nextValue ? Number(nextValue) : null)}
      options={options}
    />
  );
}

function SpecificationEditor({ productId, categoryId, variants, initial, hasDraft = false, onChange, onSaved }: {
  productId: number;
  categoryId: number;
  variants: Variant[];
  initial: Specification[];
  hasDraft?: boolean;
  onChange?: (items: Specification[]) => void;
  onSaved?: () => void;
}) {
  const attributes = useCatalog<Attribute[]>(`/categories/${categoryId}/attributes`);
  const [syncedInitial, setSyncedInitial] = useState(initial);
  const [items, setItems] = useState(initial);
  if (!hasDraft && initial !== syncedInitial) {
    setSyncedInitial(initial);
    setItems(initial);
  }
  const mutation = useCatalogMutation();
  const attributeOptions: ComboboxOption[] = [
    { value: '', label: 'Chọn thông số' },
    ...(attributes.data?.map(value => ({
      value: String(value.id),
      label: value.unit?.trim() ? `${value.name} (${value.unit.trim()})` : value.name,
    })) ?? []),
  ];
  const applyItems = (next: Specification[]) => {
    setItems(next);
    onChange?.(next);
  };
  const update = (index: number, values: Partial<Specification>) => {
    applyItems(items.map((item, i) => i === index ? { ...item, ...values } : item));
  };
  return <form className={panel} aria-label="Thông số kỹ thuật" onSubmit={event => {
    event.preventDefault(); mutation.mutate({ method: 'PUT', path: `/products/${productId}/specifications`, data: { items } }, { onSuccess: () => { showToast({ kind: 'success', text: 'Đã lưu thông số.' }); onSaved?.(); } });
  }}>
    <h2 className={sectionHeading}>Thông số kỹ thuật</h2>
    <Notice error={mutation.error} />
    <QueryState query={attributes}><fieldset disabled={mutation.isPending} className="min-w-0 space-y-3">
      {items.map((item, index) => {
        const attribute = attributes.data?.find(value => value.id === item.specAttributeId);
        return <div key={index} className="grid min-w-0 items-end gap-3 rounded-2xl border border-zinc-200/80 p-4 sm:grid-cols-2">
          <Combobox
            label="Thuộc tính"
            labelClassName="text-sm font-medium text-zinc-700"
            value={item.specAttributeId ? String(item.specAttributeId) : ''}
            required
            disabled={mutation.isPending}
            onChange={nextValue => update(index, { specAttributeId: Number(nextValue), valueText: '' })}
            options={attributeOptions}
          />
          <VariantSelect
            label="Áp dụng cho"
            value={item.variantId}
            variants={variants}
            disabled={mutation.isPending}
            onChange={variantId => update(index, { variantId })}
          />
          {attribute?.dataType === 'BOOLEAN' ? (
            <Combobox
              label="Giá trị"
              labelClassName="text-sm font-medium text-zinc-700"
              value={item.valueText}
              required
              disabled={mutation.isPending}
              onChange={nextValue => update(index, { valueText: nextValue })}
              options={BOOLEAN_SPEC_OPTIONS}
            />
          ) : (
            <label className={fieldLabel}>
              Giá trị
              <input className={control} type={attribute?.dataType === 'NUMBER' ? 'number' : 'text'} step="0.0001" required maxLength={4000} value={item.valueText} onChange={event => update(index, { valueText: event.target.value })} />
            </label>
          )}
          <button className={`${action} justify-self-start`} type="button" onClick={() => { applyItems(items.filter((_, i) => i !== index)); }}>Bỏ thông số</button>
        </div>;
      })}
      {!attributes.data?.length && <p className="text-sm text-zinc-600">Danh mục chưa có khuôn mẫu thông số. <Link className="font-semibold text-zinc-900 underline" to={`/admin/categories/${categoryId}/attributes`}>Thiết lập thông số</Link></p>}
      <div className="flex flex-wrap gap-3">
        <button className={action} type="button" disabled={!attributes.data?.length || items.length >= 500} onClick={() => { applyItems([...items, { variantId: null, specAttributeId: 0, valueText: '' }]); }}>Thêm thông số</button>
        <button className={primaryAction} type="submit">Lưu thông số</button>
      </div>
    </fieldset></QueryState>
  </form>;
}

function ImagePreviewThumb({ imageUrl, primaryImage }: { imageUrl: string; primaryImage: boolean }) {
  const trimmed = imageUrl.trim();
  const isHttps = trimmed.startsWith('https://');
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = isHttps && failedUrl === trimmed;

  return (
    <div className="relative flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
      {!trimmed ? (
        <span className="px-2 text-center text-xs text-zinc-500">Chưa có ảnh</span>
      ) : !isHttps || failed ? (
        <span className="px-2 text-center text-xs font-medium text-red-600">Không tải được ảnh</span>
      ) : (
        <img
          src={trimmed}
          alt=""
          className="h-full w-full object-contain"
          onError={() => setFailedUrl(trimmed)}
        />
      )}
      {primaryImage && (
        <span className="absolute left-1.5 top-1.5 rounded-full bg-zinc-950 px-2 py-0.5 text-[11px] font-semibold text-white">
          Đại diện
        </span>
      )}
    </div>
  );
}

const imageOrderButton = 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';

interface DraftImage extends Image {
  _localKey: string;
}

function toImagePayload(item: DraftImage): Image {
  const payload: Image = {
    variantId: item.variantId,
    imageUrl: item.imageUrl,
    primaryImage: item.primaryImage,
    sortOrder: item.sortOrder,
  };
  if (item.id !== undefined) {
    payload.id = item.id;
  }
  return payload;
}

function toDraftImages(list: Image[]): DraftImage[] {
  return normalizeImages(list).map((item, idx) => ({
    ...item,
    _localKey: item.id !== undefined ? `id-${item.id}` : `init-${idx}`,
  }));
}

const MAX_PRODUCT_IMAGES = 50;
const PENDING_UPLOAD_ERROR = 'Còn ảnh chưa tải lên. Hãy bấm Tải ảnh lên hoặc bỏ ảnh đó.';

function ImageEditor({ productId, variants, initial, hasDraft = false, onChange, onSaved }: {
  productId: number;
  variants: Variant[];
  initial: Image[];
  hasDraft?: boolean;
  onChange?: (items: Image[]) => void;
  onSaved?: () => void;
}) {
  const { getToken } = useAuthContext();
  const [syncedInitial, setSyncedInitial] = useState(initial);
  const [items, setItems] = useState<DraftImage[]>(() => toDraftImages(initial));
  const [uploading, setUploading] = useState(false);
  const [pendingUploadError, setPendingUploadError] = useState<string | null>(null);
  if (!hasDraft && initial !== syncedInitial) {
    setSyncedInitial(initial);
    setItems(toDraftImages(initial));
  }
  const itemsRef = useRef(items);
  const nextKeyRef = useRef(0);
  const pendingUploadCountRef = useRef(0);
  const mutation = useCatalogMutation();

  const handlePendingChange = (count: number) => {
    pendingUploadCountRef.current = count;
    if (count === 0) {
      setPendingUploadError(null);
    }
  };

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const makeLocalKey = () => {
    nextKeyRef.current += 1;
    return `new-${nextKeyRef.current}`;
  };
  const applyItems = (next: DraftImage[]) => {
    itemsRef.current = next;
    setItems(next);
    onChange?.(next.map(toImagePayload));
  };
  const updateUrl = (index: number, imageUrl: string) => {
    applyItems(itemsRef.current.map((item, i) => (i === index ? { ...item, imageUrl } : item)));
  };
  const handleUploadImages = async (files: File[]) => {
    const remaining = Math.max(0, MAX_PRODUCT_IMAGES - itemsRef.current.length);
    if (files.length > remaining) {
      throw new Error(
        remaining === 0
          ? `Đã đạt tối đa ${MAX_PRODUCT_IMAGES} ảnh, không còn thêm được ảnh nào.`
          : `Tối đa ${MAX_PRODUCT_IMAGES} ảnh cho mỗi sản phẩm, chỉ còn thêm được ${remaining} ảnh.`,
      );
    }
    return uploadCatalogImages(getToken, files);
  };
  const handleUploadedImages = (urls: string[]) => {
    let next = itemsRef.current;
    for (const imageUrl of urls) {
      next = addImage(next, { imageUrl, _localKey: makeLocalKey() });
    }
    applyItems(next);
  };

  const distinctGroupCount = new Set(items.map(item => item.variantId ?? null)).size;
  const showGroupHeadings = distinctGroupCount >= 2;
  const variantSkuById = new Map(variants.map(variant => [variant.id, variant.sku]));

  const renderedItems: ReactNode[] = [];
  let seenGroups = 0;
  items.forEach((item, index) => {
    const groupKey = item.variantId ?? null;
    const prevGroupKey = index > 0 ? (items[index - 1].variantId ?? null) : undefined;
    const isGroupStart = index === 0 || groupKey !== prevGroupKey;
    if (isGroupStart) {
      if (showGroupHeadings) {
        const headingText = groupKey === null
          ? 'Toàn sản phẩm'
          : (variantSkuById.get(groupKey) ?? `SKU #${groupKey}`);
        renderedItems.push(
          <p
            key={`group-${groupKey ?? 'all'}`}
            className={seenGroups > 0 ? 'pt-1 text-xs font-semibold text-zinc-600' : 'text-xs font-semibold text-zinc-600'}
          >
            {headingText}
          </p>,
        );
      }
      seenGroups += 1;
    }

    const canMoveUp = canMoveImage(items, index, 'up');
    const canMoveDown = canMoveImage(items, index, 'down');

    renderedItems.push(
      <div key={item._localKey} className="flex min-w-0 flex-col gap-4 rounded-2xl border border-zinc-200/80 p-4 sm:flex-row">
        <ImagePreviewThumb imageUrl={item.imageUrl} primaryImage={item.primaryImage} />
        <div className="grid min-w-0 flex-1 items-end gap-3 sm:grid-cols-2">
          <label className={fieldLabel}>
            Địa chỉ ảnh
            <input
              className={control}
              type="url"
              pattern="https://.*"
              maxLength={2000}
              required
              value={item.imageUrl}
              onChange={event => updateUrl(index, event.target.value)}
            />
          </label>
          <VariantSelect
            label="Áp dụng cho"
            value={item.variantId}
            variants={variants}
            disabled={mutation.isPending}
            onChange={variantId => {
              applyItems(changeImageVariant(items, index, variantId));
            }}
          />
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2.5 sm:col-span-2">
            <div className="flex shrink-0 items-center gap-2">
              <span className="whitespace-nowrap text-sm font-medium text-zinc-700 tabular-nums">
                Vị trí {item.sortOrder}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className={imageOrderButton}
                  aria-label={`Đưa ảnh ở vị trí ${item.sortOrder} lên`}
                  disabled={!canMoveUp}
                  onClick={() => {
                    applyItems(moveImage(items, index, 'up'));
                  }}
                >
                  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10 15V5m0 0-4 4m4-4 4 4" />
                  </svg>
                </button>
                <button
                  type="button"
                  className={imageOrderButton}
                  aria-label={`Đưa ảnh ở vị trí ${item.sortOrder} xuống`}
                  disabled={!canMoveDown}
                  onClick={() => {
                    applyItems(moveImage(items, index, 'down'));
                  }}
                >
                  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10 5v10m0 0-4-4m4 4 4-4" />
                  </svg>
                </button>
              </div>
            </div>
            <label className="flex shrink-0 flex-row-reverse items-center gap-2 whitespace-nowrap text-sm font-medium text-zinc-700">
              <span>Ảnh đại diện</span>
              <input
                type="radio"
                name="primary-image"
                className="size-4 shrink-0 accent-zinc-950"
                checked={item.primaryImage}
                onChange={() => {
                  applyItems(setPrimaryImage(items, index));
                }}
              />
            </label>
            <button
              className={`${action} shrink-0 sm:ml-auto`}
              type="button"
              onClick={() => {
                applyItems(removeImage(items, index));
              }}
            >
              Bỏ ảnh
            </button>
          </div>
        </div>
      </div>,
    );
  });

  return <form className={panel} aria-label="Ảnh sản phẩm" onSubmit={event => {
    event.preventDefault();
    if (mutation.isPending || uploading) return;
    if (pendingUploadCountRef.current > 0) {
      setPendingUploadError(PENDING_UPLOAD_ERROR);
      return;
    }
    setPendingUploadError(null);
    mutation.mutate(
      { method: 'PUT', path: `/products/${productId}/images`, data: { items: itemsRef.current.map(toImagePayload) } },
      { onSuccess: () => { showToast({ kind: 'success', text: 'Đã lưu ảnh.' }); onSaved?.(); } },
    );
  }}>
    <div className="mb-4 flex items-center gap-1.5">
      <h2 className={inlineHeading}>Ảnh sản phẩm</h2>
      <InfoHint
        label="Ảnh sản phẩm"
        content="Dùng đường dẫn bắt đầu bằng https:// và chọn một ảnh đại diện. Ảnh đại diện luôn ở vị trí 1 trong nhóm."
      />
    </div>
    <Notice error={mutation.error} />
    <fieldset disabled={mutation.isPending} className="min-w-0 space-y-3">
      <ImageUploadBox
        disabled={mutation.isPending}
        onBusyChange={setUploading}
        onPendingChange={handlePendingChange}
        onUpload={handleUploadImages}
        onUploaded={handleUploadedImages}
      />
      {renderedItems}
      {pendingUploadError && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {pendingUploadError}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button
          className={action}
          type="button"
          disabled={items.length >= MAX_PRODUCT_IMAGES || uploading}
          onClick={() => {
            if (uploading || itemsRef.current.length >= MAX_PRODUCT_IMAGES) return;
            applyItems(addImage(itemsRef.current, { _localKey: makeLocalKey() }));
          }}
        >
          Thêm ảnh
        </button>
        <button className={primaryAction} type="submit" disabled={mutation.isPending || uploading}>Lưu ảnh</button>
      </div>
    </fieldset>
  </form>;
}
