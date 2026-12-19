import api from './axios';

/** Public catalog contract — API-CAT-01..03 and API-PROD-01 (SOOPI-API-CON-01, Bảng 21–22). */
export type SortOption = 'soldCount,desc' | 'createdAt,desc' | 'salePrice,asc' | 'salePrice,desc' | 'avgRating,desc';

export interface ProductSummary {
  id: number;
  name: string;
  slug: string;
  categoryId: number;
  categoryName: string;
  brandId: number;
  brandName: string;
  conditionType: string;
  status: string;
  minSalePrice: number;
  minListPrice: number;
  primaryImageUrl: string | null;
  avgRating: number;
  reviewCount: number;
  inStock: boolean;
  createdAt: string;
  soldCount?: number;
  accessoryType?: string | null;
}
export interface PageMeta { page: number; size: number; totalElements: number; totalPages: number; sort: string }
export interface ProductPage { items: ProductSummary[]; meta: PageMeta }

export interface VariantItem {
  id: number;
  sku: string;
  variantName: string;
  listPrice: number;
  salePrice: number;
  stockQuantity: number;
  lowStockThreshold: number;
  active: boolean;
}

export interface ImageItem {
  id: number;
  variantId: number | null;
  imageUrl: string;
  primaryImage: boolean;
  sortOrder: number;
}

export interface SpecificationItem {
  id: number;
  variantId: number | null;
  specAttributeId: number;
  attributeName: string;
  attributeCode: string;
  unit: string | null;
  valueText: string;
  valueNumber: number | null;
}

export interface ProductDetailItem {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  warrantyMonths: number;
  conditionType: string;
  status: string;
  avgRating: number;
  reviewCount: number;
  categoryId: number;
  categoryName: string;
  brandId: number;
  brandName: string;
  variants: VariantItem[];
  images: ImageItem[];
  specifications: SpecificationItem[];
}

export interface ReviewItem {
  id: number;
  reviewerName: string;
  rating: number;
  comment: string | null;
  verifiedPurchase: boolean;
  createdAt: string;
}

export interface ReviewPage {
  items: ReviewItem[];
  meta: PageMeta;
}

export interface CompareProductItem {
  id: number;
  name: string;
  slug: string;
  brandId: number;
  brandName: string;
  conditionType: string;
  warrantyMonths: number;
  avgRating: number;
  reviewCount: number;
  primaryImageUrl: string | null;
  inStock: boolean;
  variants: VariantItem[];
  specifications: SpecificationItem[];
}

export interface CompareAttributeRow {
  specAttributeId: number;
  code: string;
  name: string;
  unit: string | null;
  displayOrder: number;
}

export interface CompareResult {
  categoryId: number;
  categoryName: string;
  products: CompareProductItem[];
  attributes: CompareAttributeRow[];
}
export interface CategoryItem { id: number; parentId: number | null; name: string; slug: string; description: string | null }
export interface BrandItem { id: number; name: string; slug: string; logoUrl: string | null; productCount: number }
export interface SpecOption { value: string; label: string; productCount: number }
export interface SpecAttribute {
  id: number;
  code: string;
  name: string;
  unit: string | null;
  dataType: 'TEXT' | 'NUMBER' | 'BOOLEAN';
  displayOrder: number;
  minValue: number | null;
  maxValue: number | null;
  options: SpecOption[];
}

/** Everything the search page keeps in the URL, so results can be shared and survive reloads. */
export interface ProductFilters {
  keyword: string;
  categoryId: number | null;
  brandIds: number[];
  minPrice: number | null;
  maxPrice: number | null;
  inStock: boolean;
  /** spec code -> selected option values (OR-ed by the backend). */
  specs: Record<string, string[]>;
  sort: SortOption;
  page: number;
}

export const PAGE_SIZE = 20;
export const SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: 'soldCount,desc', label: 'Tiêu biểu' },
  { value: 'createdAt,desc', label: 'Hàng mới về' },
  { value: 'salePrice,asc', label: 'Từ thấp đến cao' },
  { value: 'salePrice,desc', label: 'Từ cao đến thấp' },
  { value: 'avgRating,desc', label: 'Xếp hạng cao nhất' },
];
export const EMPTY_FILTERS: ProductFilters = {
  keyword: '', categoryId: null, brandIds: [], minPrice: null, maxPrice: null,
  inStock: false, specs: {}, sort: 'createdAt,desc', page: 0,
};

const SPEC_PARAM = /^specs\[([a-z0-9_]{1,100})\]$/;
const positiveInt = (raw: string | null) => {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
};
const price = (raw: string | null) => {
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
};
const splitValues = (raw: string) => raw.split(',').map(v => v.trim()).filter(Boolean);

/** Reads filters from the page URL, dropping anything malformed instead of failing the whole page. */
export function parseFilters(params: URLSearchParams): ProductFilters {
  const sort = params.get('sort');
  const categoryId = positiveInt(params.get('categoryId'));
  const specs: Record<string, string[]> = {};
  if (categoryId !== null) {
    params.forEach((value, key) => {
      const match = SPEC_PARAM.exec(key);
      if (!match) return;
      // One value per repeated parameter: spec values may themselves contain commas (e.g. "USB-C, HDMI").
      const trimmed = value.trim();
      if (trimmed && !(specs[match[1]] ?? []).includes(trimmed)) specs[match[1]] = [...(specs[match[1]] ?? []), trimmed];
    });
  }
  let minPrice = price(params.get('minPrice'));
  let maxPrice = price(params.get('maxPrice'));
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) [minPrice, maxPrice] = [maxPrice, minPrice];
  return {
    keyword: (params.get('keyword') ?? '').trim().slice(0, 100),
    categoryId,
    brandIds: [...new Set(splitValues(params.get('brandIds') ?? '').map(positiveInt).filter((id): id is number => id !== null))],
    minPrice,
    maxPrice,
    inStock: params.get('inStock') === 'true',
    specs,
    sort: SORT_OPTIONS.some(option => option.value === sort) ? sort as SortOption : 'createdAt,desc',
    page: Number(params.get('page')) > 0 && Number.isSafeInteger(Number(params.get('page'))) ? Number(params.get('page')) : 0,
  };
}

/**
 * Serialises filters for both the page URL and the API (the backend accepts the same names).
 * Defaults are omitted to keep URLs short; specs only make sense within a category.
 */
export function toQuery(filters: ProductFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.keyword.trim()) params.set('keyword', filters.keyword.trim());
  if (filters.categoryId !== null) params.set('categoryId', String(filters.categoryId));
  if (filters.brandIds.length) params.set('brandIds', filters.brandIds.join(','));
  if (filters.minPrice !== null) params.set('minPrice', String(filters.minPrice));
  if (filters.maxPrice !== null) params.set('maxPrice', String(filters.maxPrice));
  if (filters.inStock) params.set('inStock', 'true');
  if (filters.categoryId !== null) {
    Object.keys(filters.specs).sort().forEach(code => {
      filters.specs[code].forEach(value => params.append(`specs[${code}]`, value));
    });
  }
  if (filters.sort !== 'createdAt,desc') params.set('sort', filters.sort);
  if (filters.page > 0) params.set('page', String(filters.page));
  return params;
}

export const hasActiveFilters = (filters: ProductFilters) =>
  toQuery({ ...filters, sort: 'createdAt,desc', page: 0 }).toString() !== '';

/** Toggles one value in a list, used for brand and spec checkboxes. */
export function toggle<T>(values: T[], value: T): T[] {
  return values.includes(value) ? values.filter(v => v !== value) : [...values, value];
}

export async function searchProducts(filters: ProductFilters, signal?: AbortSignal): Promise<ProductPage> {
  const params = toQuery(filters);
  params.set('size', String(PAGE_SIZE));
  const response = await api.get<{ data: { items: ProductSummary[] }; meta: PageMeta }>('/products', {
    params, signal, notifyOnError: false,
  });
  return { items: response.data.data.items, meta: response.data.meta };
}

export async function fetchCatalogShowcase(signal?: AbortSignal): Promise<ProductPage> {
  const response = await api.get<{ data: { items: ProductSummary[] }; meta: PageMeta }>('/products', {
    params: { size: '100' }, signal, notifyOnError: false,
  });
  return { items: response.data.data.items, meta: response.data.meta };
}

export async function fetchCategories(signal?: AbortSignal): Promise<CategoryItem[]> {
  return (await api.get<{ data: CategoryItem[] }>('/categories', { signal, notifyOnError: false })).data.data;
}

export async function fetchBrands(categoryId: number | null, signal?: AbortSignal): Promise<BrandItem[]> {
  const params = categoryId === null ? undefined : { categoryId };
  return (await api.get<{ data: BrandItem[] }>('/brands', { params, signal, notifyOnError: false })).data.data;
}

export async function fetchSpecAttributes(categoryId: number, signal?: AbortSignal): Promise<SpecAttribute[]> {
  return (await api.get<{ data: SpecAttribute[] }>(`/categories/${categoryId}/spec-attributes`, {
    signal, notifyOnError: false,
  })).data.data;
}

export async function fetchProductDetail(idOrSlug: string, signal?: AbortSignal): Promise<ProductDetailItem> {
  return (await api.get<{ data: ProductDetailItem }>(`/products/${encodeURIComponent(idOrSlug)}`, {
    signal, notifyOnError: false,
  })).data.data;
}

export async function fetchProductReviews(
  idOrSlug: string,
  page = 0,
  size = 10,
  signal?: AbortSignal,
): Promise<ReviewPage> {
  const response = await api.get<{ data: { items: ReviewItem[] }; meta: PageMeta }>(
    `/products/${encodeURIComponent(idOrSlug)}/reviews`,
    { params: { page, size }, signal, notifyOnError: false },
  );
  return { items: response.data.data.items, meta: response.data.meta };
}

export async function fetchCompareProducts(ids: number[], signal?: AbortSignal): Promise<CompareResult> {
  return (await api.get<{ data: CompareResult }>('/products/compare', {
    params: { ids: ids.join(',') },
    signal,
    notifyOnError: false,
  })).data.data;
}

const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
export const formatPrice = (value: number) => vnd.format(value);
