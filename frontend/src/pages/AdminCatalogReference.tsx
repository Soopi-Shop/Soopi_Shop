import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, SyntheticEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { action, control, Notice, primaryAction, QueryState, RecordForm } from '../components/CatalogControls';
import type { Field, Values } from '../components/CatalogControls';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ImageUploadBox } from '../components/ImageUploadBox';
import { SortableHeader } from '../components/SortableHeader';
import { useAuthContext } from '../hooks/useAuthContext';
import { useCatalog, useCatalogMutation } from '../hooks/useCatalog';
import { catalogError, uploadCatalogImages } from '../lib/catalog';
import type { Attribute, Brand, Category } from '../lib/catalog';
import { showToast } from '../lib/toast';

type CatalogKind = 'categories' | 'brands' | 'attributes';
type CatalogRecord = Category | Brand | Attribute;
type CatalogSort = '' | 'name,asc' | 'name,desc' | 'productCount,desc' | 'productCount,asc';

function normalizeVietnamese(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

type FormDialogState =
  | { mode: 'create'; key: number; opener: HTMLElement | null }
  | { mode: 'edit'; record: CatalogRecord; key: number; opener: HTMLElement | null };

const rowAction = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
const dangerRowAction = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 transition hover:border-red-500 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50';
const PENDING_UPLOAD_ERROR = 'Còn ảnh chưa tải lên. Hãy bấm Tải ảnh lên hoặc bỏ ảnh đó.';

const DATA_TYPE_LABELS: Record<Attribute['dataType'], string> = {
  TEXT: 'Chữ',
  NUMBER: 'Số',
  BOOLEAN: 'Có hoặc không',
};

const DATA_TYPE_OPTIONS: { value: Attribute['dataType']; label: string }[] = [
  { value: 'TEXT', label: DATA_TYPE_LABELS.TEXT },
  { value: 'NUMBER', label: DATA_TYPE_LABELS.NUMBER },
  { value: 'BOOLEAN', label: DATA_TYPE_LABELS.BOOLEAN },
];

function BrandLogo({
  name,
  logoUrl,
  size = 'sm',
}: {
  name: string;
  logoUrl: string | null;
  size?: 'sm' | 'lg';
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const trimmedUrl = logoUrl?.trim() ?? '';
  const showImage = Boolean(trimmedUrl) && failedUrl !== trimmedUrl;
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?';
  const boxClass = size === 'lg'
    ? 'h-16 w-16 rounded-xl'
    : 'h-8 w-8 rounded-lg';
  const textClass = size === 'lg' ? 'text-xl' : 'text-xs';

  if (showImage) {
    return (
      <img
        src={trimmedUrl}
        alt=""
        className={`${boxClass} shrink-0 border border-zinc-200 bg-white object-contain`}
        onError={() => setFailedUrl(trimmedUrl)}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex ${boxClass} shrink-0 items-center justify-center border border-zinc-200 bg-zinc-100 ${textClass} font-semibold text-zinc-600`}
    >
      {initial}
    </span>
  );
}

function VisibilitySwitch({
  name,
  active,
  disabled,
  onToggle,
}: {
  name: string;
  active: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={`Hiển thị ${name}`}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 ${
        active ? 'bg-zinc-950' : 'bg-zinc-300'
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
          active ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

function FormDialog({
  titleId,
  busy,
  opener,
  onClose,
  children,
}: {
  titleId: string;
  busy: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  const openerRef = useRef<HTMLElement | null>(opener);
  const ignoreNextCancelRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const returnFocusTo = openerRef.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);

    if (dialog && !dialog.open) {
      dialog.showModal();
    }

    return () => {
      if (dialog?.open && typeof dialog.close === 'function') {
        dialog.close();
      }
      if (returnFocusTo && returnFocusTo.isConnected) {
        returnFocusTo.focus();
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (
        event.defaultPrevented
        || ignoreNextCancelRef.current
        || Boolean(dialogRef.current?.querySelector('[role="dialog"], [role="listbox"]'))
      ) {
        return;
      }
      event.preventDefault();
      if (!busy) {
        onCloseRef.current();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [busy]);

  const handleKeyDownCapture = (event: ReactKeyboardEvent<HTMLDialogElement>) => {
    if (event.key === 'Escape' && dialogRef.current?.querySelector('[role="dialog"], [role="listbox"]')) {
      ignoreNextCancelRef.current = true;
      const timer = setTimeout(() => {
        ignoreNextCancelRef.current = false;
      }, 0);
      const handle = timer as unknown as { unref?: () => void };
      if (typeof handle?.unref === 'function') {
        handle.unref();
      }
    }
  };

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    if (
      busy
      || ignoreNextCancelRef.current
      || event.defaultPrevented
      || Boolean(dialogRef.current?.querySelector('[role="dialog"], [role="listbox"]'))
    ) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onKeyDownCapture={handleKeyDownCapture}
      onCancel={handleCancel}
      className="m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-[560px] overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 text-left text-zinc-950 backdrop:bg-black/40"
    >
      {children}
    </dialog>
  );
}

export function AdminCatalogReference({ kind }: { kind: CatalogKind }) {
  const { categoryId } = useParams();
  const { getToken } = useAuthContext();
  const path = kind === 'attributes' ? `/categories/${categoryId}/attributes` : `/${kind}`;
  const records = useCatalog<CatalogRecord[]>(path);
  const categories = useCatalog<Category[]>(kind === 'brands' ? null : '/categories');
  const mutation = useCatalogMutation();
  const formTitleId = useId();
  const revisionRef = useRef(0);
  const inFlightRef = useRef(false);
  const logoUploadingRef = useRef(false);
  const logoPendingCountRef = useRef(0);
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoPendingErrorState, setLogoPendingErrorState] = useState<{ scope: string; key: number; message: string } | null>(null);

  const handleLogoBusyChange = (busy: boolean) => {
    logoUploadingRef.current = busy;
    setLogoUploading(busy);
  };

  const handleLogoPendingChange = (count: number) => {
    logoPendingCountRef.current = count;
    if (count === 0) {
      setLogoPendingErrorState(null);
    }
  };

  const [prevPath, setPrevPath] = useState(path);
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState<CatalogSort>('');
  if (prevPath !== path) {
    setPrevPath(path);
    setSearchQuery('');
    setSort('');
  }

  const [formDialogState, setFormDialogState] = useState<{ scope: string; dialog: FormDialogState | null }>({
    scope: path,
    dialog: null,
  });
  const [confirmState, setConfirmState] = useState<{ scope: string; target: CatalogRecord | null }>({
    scope: path,
    target: null,
  });
  const [brandDraft, setBrandDraft] = useState<{ key: number; name: string; logoUrl: string } | null>(null);

  const formDialog = formDialogState.scope === path ? formDialogState.dialog : null;
  const confirmTarget = confirmState.scope === path ? confirmState.target : null;
  const editingRecord = formDialog?.mode === 'edit' ? formDialog.record : null;
  const isBusy = mutation.isPending;

  const currentCategory = kind === 'attributes' && categoryId
    ? categories.data?.find(item => String(item.id) === categoryId)
    : undefined;
  const currentCategoryName = currentCategory?.name?.trim() || '';

  const pageTitle = kind === 'categories'
    ? 'Quản lý danh mục'
    : kind === 'brands'
      ? 'Quản lý thương hiệu'
      : currentCategoryName
        ? `Thông số của ${currentCategoryName}`
        : 'Thông số';

  const entityLabel = kind === 'categories'
    ? 'danh mục'
    : kind === 'brands'
      ? 'thương hiệu'
      : 'thông số';

  const addButtonLabel = `Thêm ${entityLabel}`;
  const submitLabel = `Lưu ${entityLabel}`;
  const emptyMessage = `Chưa có ${entityLabel} nào.`;
  const tableCaption = kind === 'categories'
    ? 'Danh sách danh mục'
    : kind === 'brands'
      ? 'Danh sách thương hiệu'
      : 'Danh sách thông số';

  const defaults: Values = kind === 'categories'
    ? { parentId: null, name: '', slug: '', description: '', active: true }
    : kind === 'brands'
      ? { name: '', slug: '', logoUrl: '', active: true }
      : { name: '', code: '', unit: '', dataType: 'TEXT', filterable: true, displayOrder: 0 };

  const fields: Field[] = [
    { name: 'name', label: 'Tên', required: true, maxLength: 150 },
    ...(kind === 'attributes' ? [
      {
        name: 'code',
        label: 'Mã thông số',
        required: true,
        maxLength: 100,
        pattern: '[a-z][a-z0-9_]*',
        placeholder: 'so_nhan',
        title: 'Bắt đầu bằng chữ thường, chỉ dùng chữ thường không dấu, số và dấu gạch dưới.',
      },
      { name: 'dataType', label: 'Kiểu dữ liệu', type: 'select' as const, options: DATA_TYPE_OPTIONS },
      { name: 'unit', label: 'Đơn vị', maxLength: 50 },
      { name: 'displayOrder', label: 'Thứ tự', type: 'number' as const, required: true, min: 0 },
      { name: 'filterable', label: 'Cho phép lọc', type: 'checkbox' as const },
    ] : [
      {
        name: 'slug',
        label: 'Đường dẫn',
        required: true,
        maxLength: 150,
        pattern: '[a-z0-9]+(-[a-z0-9]+)*',
        placeholder: kind === 'brands' ? 'cooler-master' : 'card-man-hinh',
        title: 'Chỉ dùng chữ thường không dấu, số và dấu gạch ngang.',
      },
      ...(kind === 'categories' ? [
        {
          name: 'parentId',
          label: 'Danh mục cha',
          type: 'select' as const,
          nullable: true,
          options: [
            { value: '', label: 'Không có' },
            ...(categories.data ?? [])
              .filter(item => item.id !== editingRecord?.id)
              .map(item => ({ value: item.id, label: item.name })),
          ],
        },
        { name: 'active', label: 'Hiển thị', type: 'checkbox' as const },
        { name: 'description', label: 'Mô tả', type: 'textarea' as const, maxLength: 10000 },
      ] : [
        { name: 'logoUrl', label: 'Địa chỉ logo', type: 'url' as const, nullable: true, maxLength: 2000 },
        { name: 'active', label: 'Hiển thị', type: 'checkbox' as const },
      ]),
    ]),
  ];

  const openCreateDialog = (opener: HTMLElement | null) => {
    if (mutation.isPending || inFlightRef.current) return;
    mutation.reset();
    logoPendingCountRef.current = 0;
    setLogoPendingErrorState(null);
    revisionRef.current += 1;
    setFormDialogState({ scope: path, dialog: { mode: 'create', key: revisionRef.current, opener } });
  };

  const openEditDialog = (record: CatalogRecord, opener: HTMLElement | null) => {
    if (mutation.isPending || inFlightRef.current) return;
    mutation.reset();
    logoPendingCountRef.current = 0;
    setLogoPendingErrorState(null);
    revisionRef.current += 1;
    setFormDialogState({ scope: path, dialog: { mode: 'edit', record, key: revisionRef.current, opener } });
  };

  const closeFormDialog = () => {
    if (mutation.isPending || logoUploadingRef.current || inFlightRef.current) return;
    mutation.reset();
    logoPendingCountRef.current = 0;
    setLogoPendingErrorState(null);
    setFormDialogState({ scope: path, dialog: null });
  };

  const save = async (data: Values) => {
    if (mutation.isPending || logoUploadingRef.current || inFlightRef.current) return;
    if (kind === 'brands' && logoPendingCountRef.current > 0) {
      mutation.reset();
      setLogoPendingErrorState(formDialog ? { scope: path, key: formDialog.key, message: PENDING_UPLOAD_ERROR } : null);
      return;
    }
    setLogoPendingErrorState(null);
    inFlightRef.current = true;
    const isEdit = editingRecord !== null;
    const savedName = String(data.name ?? '').trim() || editingRecord?.name || '';
    try {
      await mutation.mutateAsync({
        method: isEdit ? 'PUT' : 'POST',
        path: isEdit ? `${path}/${editingRecord.id}` : path,
        data,
      });
      setFormDialogState({ scope: path, dialog: null });
      showToast({ kind: 'success', text: `Đã lưu ${entityLabel} ${savedName}.` });
    } catch {
      /* Error is rendered inside the form dialog. */
    } finally {
      inFlightRef.current = false;
    }
  };

  const openDeleteConfirm = (item: CatalogRecord) => {
    if (mutation.isPending || inFlightRef.current) return;
    mutation.reset();
    setConfirmState({ scope: path, target: item });
  };

  const cancelDelete = () => {
    if (mutation.isPending || inFlightRef.current) return;
    mutation.reset();
    setConfirmState({ scope: path, target: null });
  };

  const confirmDelete = async () => {
    if (!confirmTarget || mutation.isPending || inFlightRef.current) return;
    inFlightRef.current = true;
    const targetName = confirmTarget.name;
    try {
      await mutation.mutateAsync({ method: 'DELETE', path: `${path}/${confirmTarget.id}` });
      setConfirmState({ scope: path, target: null });
      showToast({
        kind: 'success',
        text: kind === 'attributes'
          ? `Đã xóa thông số ${targetName}.`
          : `Đã ẩn ${entityLabel} ${targetName}.`,
      });
    } catch {
      /* Error is rendered inside ConfirmDialog. */
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleToggleActive = async (item: Category | Brand) => {
    if (mutation.isPending || inFlightRef.current) return;
    if (item.active) {
      openDeleteConfirm(item);
      return;
    }
    inFlightRef.current = true;
    mutation.reset();
    const payload = kind === 'categories'
      ? {
          name: item.name,
          slug: item.slug,
          parentId: (item as Category).parentId ?? null,
          description: (item as Category).description ?? '',
          active: true,
        }
      : {
          name: item.name,
          slug: item.slug,
          logoUrl: (item as Brand).logoUrl && (item as Brand).logoUrl !== '' ? (item as Brand).logoUrl : null,
          active: true,
        };
    try {
      await mutation.mutateAsync({ method: 'PUT', path: `${path}/${item.id}`, data: payload });
      showToast({ kind: 'success', text: `Đã hiện lại ${entityLabel} ${item.name}.` });
    } catch (error) {
      showToast({ kind: 'error', text: catalogError(error) });
    } finally {
      inFlightRef.current = false;
    }
  };

  const items = records.data ?? [];
  const displayedItems = useMemo(() => {
    const source = records.data ?? [];
    if (kind === 'attributes') return source;
    const normalizedQuery = normalizeVietnamese(searchQuery.trim());
    const list = (source as (Category | Brand)[]).filter(item => {
      if (!normalizedQuery) return true;
      return normalizeVietnamese(item.name).includes(normalizedQuery)
        || normalizeVietnamese(item.slug).includes(normalizedQuery);
    });
    if (!sort) return list;
    const compareName = (a: Category | Brand, b: Category | Brand) =>
      a.name.localeCompare(b.name, 'vi') || (a.id - b.id);
    return [...list].sort((a, b) => {
      if (sort === 'name,asc') return compareName(a, b);
      if (sort === 'name,desc') return -compareName(a, b);
      const aHas = typeof a.productCount === 'number';
      const bHas = typeof b.productCount === 'number';
      if (aHas !== bHas) return aHas ? -1 : 1;
      const aCount = aHas ? (a.productCount as number) : 0;
      const bCount = bHas ? (b.productCount as number) : 0;
      if (aCount !== bCount) {
        return sort === 'productCount,desc' ? bCount - aCount : aCount - bCount;
      }
      return compareName(a, b);
    });
  }, [records.data, kind, searchQuery, sort]);

  const categoryNameById = new Map((categories.data ?? []).map(item => [item.id, item.name]));
  const dialogTitle = formDialog?.mode === 'edit' ? `Sửa ${entityLabel}` : `Thêm ${entityLabel}`;
  const brandPreviewName = formDialog && kind === 'brands'
    ? (brandDraft?.key === formDialog.key ? brandDraft.name : (editingRecord ? editingRecord.name : ''))
    : '';
  const brandPreviewLogoUrl = formDialog && kind === 'brands'
    ? (brandDraft?.key === formDialog.key ? brandDraft.logoUrl : (editingRecord ? ((editingRecord as Brand).logoUrl ?? '') : ''))
    : '';
  const logoPendingError = formDialog && kind === 'brands'
    && logoPendingErrorState?.scope === path
    && logoPendingErrorState.key === formDialog.key
    ? logoPendingErrorState.message
    : null;

  return (
    <section className="mx-auto w-full min-w-0 max-w-7xl space-y-5 text-left text-zinc-950">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <h1 className="m-0! text-2xl! font-extrabold! tracking-tight! text-zinc-950!">
          {pageTitle}
        </h1>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {kind === 'attributes' && (
            <Link className={action} to="/admin/categories">
              Về danh mục
            </Link>
          )}
          <button
            type="button"
            className={primaryAction}
            disabled={isBusy}
            onClick={event => openCreateDialog(event.currentTarget)}
          >
            {addButtonLabel}
          </button>
        </div>
      </div>

      {kind !== 'attributes' && (
        <div className="rounded-2xl border border-zinc-200/80 bg-white p-3.5">
          <label className="flex min-w-0 max-w-md flex-col gap-1.5 text-xs font-semibold text-zinc-600">
            {kind === 'categories' ? 'Tìm danh mục' : 'Tìm thương hiệu'}
            <input
              type="search"
              value={searchQuery}
              onChange={event => setSearchQuery(event.target.value)}
              placeholder="Tên hoặc đường dẫn"
              className={control}
            />
          </label>
        </div>
      )}

      {kind === 'attributes' && <Notice error={categories.error} />}

      <QueryState query={records}>
        <div className="min-w-0">
          <p role="status" className="mt-0! mx-0! mb-3! text-xs font-medium tabular-nums text-zinc-500">
            {displayedItems.length} {entityLabel}
          </p>
          {items.length === 0 ? (
            <p className="m-0! rounded-2xl border border-zinc-200/80 bg-white p-6 text-center text-sm text-zinc-500">
              {emptyMessage}
            </p>
          ) : displayedItems.length === 0 ? (
            <p className="m-0! rounded-2xl border border-zinc-200/80 bg-white p-6 text-center text-sm text-zinc-500">
              {`Không tìm thấy ${entityLabel} phù hợp.`}
            </p>
          ) : (
            <div className="min-w-0 overflow-x-auto rounded-2xl border border-zinc-200/80 bg-white">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">{tableCaption}</caption>
                {kind === 'categories' && (
                  <>
                    <thead className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold text-zinc-600">
                      <tr>
                        <SortableHeader
                          label="Tên"
                          field="name"
                          currentSort={sort}
                          defaultDirection="asc"
                          align="left"
                          className="whitespace-nowrap py-3 pl-4 pr-3 text-xs"
                          onSort={next => setSort(next as CatalogSort)}
                        />
                        <th className="whitespace-nowrap px-3 py-3 text-xs">Đường dẫn</th>
                        <th className="whitespace-nowrap px-3 py-3 text-xs">Danh mục cha</th>
                        <SortableHeader
                          label="Số sản phẩm"
                          field="productCount"
                          currentSort={sort}
                          defaultDirection="desc"
                          align="right"
                          className="whitespace-nowrap px-3 py-3 text-right text-xs"
                          onSort={next => setSort(next as CatalogSort)}
                        />
                        <th className="whitespace-nowrap pl-12 pr-3 py-3 text-xs">Hiển thị</th>
                        <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right text-xs">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {(displayedItems as Category[]).map(item => (
                        <tr
                          key={item.id}
                          className={item.active ? 'hover:bg-zinc-50/60' : 'bg-zinc-50/70 hover:bg-zinc-100/70'}
                        >
                          <td className="min-w-[10rem] break-words py-3 pl-4 pr-3 font-medium text-zinc-900">
                            {item.name}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-zinc-500">
                            {item.slug}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-zinc-600">
                            {item.parentId != null ? (categoryNameById.get(item.parentId) ?? '—') : '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-zinc-700">
                            {typeof item.productCount === 'number' ? item.productCount : '—'}
                          </td>
                          <td className="whitespace-nowrap pl-12 pr-3 py-3">
                            <VisibilitySwitch
                              name={item.name}
                              active={item.active}
                              disabled={isBusy}
                              onToggle={() => { void handleToggleActive(item); }}
                            />
                          </td>
                          <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <Link className={rowAction} to={`/admin/categories/${item.id}/attributes`}>
                                Thông số
                              </Link>
                              <button
                                type="button"
                                className={rowAction}
                                disabled={isBusy}
                                onClick={event => openEditDialog(item, event.currentTarget)}
                              >
                                Sửa
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                )}

                {kind === 'brands' && (
                  <>
                    <thead className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold text-zinc-600">
                      <tr>
                        <SortableHeader
                          label="Thương hiệu"
                          field="name"
                          currentSort={sort}
                          defaultDirection="asc"
                          align="left"
                          className="whitespace-nowrap py-3 pl-4 pr-3 text-xs"
                          onSort={next => setSort(next as CatalogSort)}
                        />
                        <th className="whitespace-nowrap px-3 py-3 text-xs">Đường dẫn</th>
                        <SortableHeader
                          label="Số sản phẩm"
                          field="productCount"
                          currentSort={sort}
                          defaultDirection="desc"
                          align="right"
                          className="whitespace-nowrap px-3 py-3 text-right text-xs"
                          onSort={next => setSort(next as CatalogSort)}
                        />
                        <th className="whitespace-nowrap pl-12 pr-3 py-3 text-xs">Hiển thị</th>
                        <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right text-xs">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {(displayedItems as Brand[]).map(item => (
                        <tr
                          key={item.id}
                          className={item.active ? 'hover:bg-zinc-50/60' : 'bg-zinc-50/70 hover:bg-zinc-100/70'}
                        >
                          <td className="min-w-[10rem] py-3 pl-4 pr-3">
                            <div className="flex items-center gap-2.5">
                              <BrandLogo name={item.name} logoUrl={item.logoUrl} />
                              <span className="break-words font-medium text-zinc-900">{item.name}</span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-zinc-500">
                            {item.slug}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-zinc-700">
                            {typeof item.productCount === 'number' ? item.productCount : '—'}
                          </td>
                          <td className="whitespace-nowrap pl-12 pr-3 py-3">
                            <VisibilitySwitch
                              name={item.name}
                              active={item.active}
                              disabled={isBusy}
                              onToggle={() => { void handleToggleActive(item); }}
                            />
                          </td>
                          <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right">
                            <button
                              type="button"
                              className={rowAction}
                              disabled={isBusy}
                              onClick={event => openEditDialog(item, event.currentTarget)}
                            >
                              Sửa
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                )}

                {kind === 'attributes' && (
                  <>
                    <thead className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold text-zinc-600">
                      <tr>
                        <th className="whitespace-nowrap py-3 pl-4 pr-3 text-xs">Tên</th>
                        <th className="whitespace-nowrap px-3 py-3 text-xs">Mã</th>
                        <th className="whitespace-nowrap px-3 py-3 text-xs">Kiểu dữ liệu</th>
                        <th className="whitespace-nowrap px-3 py-3 text-xs">Đơn vị</th>
                        <th className="whitespace-nowrap px-3 py-3 text-xs">Bộ lọc</th>
                        <th className="whitespace-nowrap px-3 py-3 text-right text-xs">Thứ tự</th>
                        <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right text-xs">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {(displayedItems as Attribute[]).map(item => (
                        <tr key={item.id} className="hover:bg-zinc-50/60">
                          <td className="min-w-[9rem] break-words py-3 pl-4 pr-3 font-medium text-zinc-900">
                            {item.name}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-zinc-500">
                            {item.code}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-zinc-700">
                            {DATA_TYPE_LABELS[item.dataType]}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-zinc-600">
                            {item.unit?.trim() ? item.unit.trim() : '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-zinc-700">
                            {item.filterable ? 'Có' : 'Không'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-zinc-700">
                            {item.displayOrder}
                          </td>
                          <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                className={rowAction}
                                disabled={isBusy}
                                onClick={event => openEditDialog(item, event.currentTarget)}
                              >
                                Sửa
                              </button>
                              <button
                                type="button"
                                className={dangerRowAction}
                                disabled={isBusy}
                                onClick={() => openDeleteConfirm(item)}
                              >
                                Xóa
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                )}
              </table>
            </div>
          )}
        </div>
      </QueryState>

      {formDialog && (
        <FormDialog
          key={`${path}-${formDialog.key}`}
          titleId={formTitleId}
          busy={isBusy || logoUploading}
          opener={formDialog.opener}
          onClose={closeFormDialog}
        >
          <RecordForm
            key={`${path}-${formDialog.key}`}
            title={dialogTitle}
            headingId={formTitleId}
            className="space-y-4 text-left text-zinc-950"
            fields={fields}
            initial={editingRecord ? { ...editingRecord } as unknown as Values : defaults}
            busy={isBusy}
            actionsDisabled={logoUploading}
            error={mutation.error}
            submitLabel={submitLabel}
            onChange={kind === 'brands' ? values => {
              setBrandDraft({
                key: formDialog.key,
                name: String(values.name ?? ''),
                logoUrl: String(values.logoUrl ?? ''),
              });
            } : undefined}
            extra={kind === 'brands' ? ({ setValue }) => (
              <div className="space-y-2">
                <span className="block text-sm font-medium text-zinc-700">Logo</span>
                <div className="flex flex-col items-start gap-3 sm:flex-row">
                  <BrandLogo name={brandPreviewName} logoUrl={brandPreviewLogoUrl} size="lg" />
                  <div className="w-full min-w-0 flex-1 space-y-2">
                    <ImageUploadBox
                      multiple={false}
                      disabled={isBusy}
                      onBusyChange={handleLogoBusyChange}
                      onPendingChange={handleLogoPendingChange}
                      onUpload={files => uploadCatalogImages(getToken, files)}
                      onUploaded={urls => {
                        if (urls[0]) setValue('logoUrl', urls[0]);
                      }}
                    />
                    {logoPendingError && (
                      <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                        {logoPendingError}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : undefined}
            onCancel={closeFormDialog}
            onSave={data => { void save(data); }}
          />
        </FormDialog>
      )}

      {confirmTarget && (
        <ConfirmDialog
          title={kind === 'categories' ? 'Ẩn danh mục?' : kind === 'brands' ? 'Ẩn thương hiệu?' : 'Xóa thông số?'}
          message={kind === 'attributes'
            ? `"${confirmTarget.name}" sẽ bị xóa. Chỉ xóa được khi chưa có sản phẩm sử dụng.`
            : `"${confirmTarget.name}" sẽ bị ẩn, bạn có thể bật lại bất cứ lúc nào. Sản phẩm thuộc ${kind === 'categories' ? 'danh mục' : 'thương hiệu'} này cũng không còn hiện với khách hàng.`}
          confirmLabel={kind === 'categories' ? 'Ẩn danh mục' : kind === 'brands' ? 'Ẩn thương hiệu' : 'Xóa thông số'}
          pending={isBusy}
          error={mutation.error}
          onConfirm={confirmDelete}
          onCancel={cancelDelete}
        />
      )}
    </section>
  );
}
