import axios from 'axios';
import api from './axios';
import { getApiErrorMessage } from './apiFeedback';

export interface Category { id: number; parentId: number | null; name: string; slug: string; description: string | null; active: boolean; productCount?: number }
export interface Brand { id: number; name: string; slug: string; logoUrl: string | null; active: boolean; productCount?: number }
export interface Attribute { id: number; categoryId: number; name: string; code: string; unit: string | null; dataType: 'TEXT' | 'NUMBER' | 'BOOLEAN'; filterable: boolean; displayOrder: number }
export interface Product { id: number; categoryId: number; brandId: number; name: string; slug: string; description: string | null; warrantyMonths: number; conditionType: string; status: string; avgRating: number; reviewCount: number; primaryImageUrl?: string | null }
export interface Variant { id: number; productId: number; sku: string; variantName: string; listPrice: number; salePrice: number; stockQuantity: number; lowStockThreshold: number; active: boolean }
export interface Image { id?: number; variantId: number | null; imageUrl: string; primaryImage: boolean; sortOrder: number }
export interface Specification { id?: number; variantId: number | null; specAttributeId: number; valueText: string }
export interface ProductDetail { product: Product; variants: Variant[]; images: Image[]; specifications: Specification[] }
export interface ProductPage { items: Product[]; page: number; size: number; totalElements: number; totalPages: number }

export async function catalogRequest<T>(getToken: () => Promise<string | null>, method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập lại.');
  const response = await api.request<{ success: boolean; data: T }>({ method, url: `/admin${path}`, data, signal,
    headers: { Authorization: `Bearer ${token}` }, notifyOnError: false });
  if (!response.data.success) throw new Error('Yêu cầu chưa được hoàn tất.');
  return response.data.data;
}

export async function uploadCatalogImage(
  getToken: () => Promise<string | null>,
  file: File,
  signal?: AbortSignal,
): Promise<string> {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập lại.');
  const formData = new FormData();
  formData.append('file', file);
  const response = await api.post<{ success: boolean; data: { url: string } }>('/admin/images', formData, {
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'multipart/form-data',
    },
    notifyOnError: false,
  });
  const url = response.data?.data?.url;
  if (!response.data?.success || typeof url !== 'string' || !url.trim()) {
    throw new Error('Không thể tải ảnh lên. Vui lòng thử lại.');
  }
  return url;
}

export async function uploadCatalogImages(
  getToken: () => Promise<string | null>,
  files: readonly File[],
  signal?: AbortSignal,
): Promise<string[]> {
  const urls: string[] = [];
  for (const file of files) {
    urls.push(await uploadCatalogImage(getToken, file, signal));
  }
  return urls;
}

const messages: Record<string, string> = {
  CATALOG_NOT_FOUND: 'Không tìm thấy bản ghi. Vui lòng tải lại danh sách.',
  CATALOG_DUPLICATE_SKU: 'Mã SKU đã tồn tại, kể cả trong danh sách đã ẩn.',
  CATALOG_DUPLICATE_VALUE: 'Tên hoặc mã định danh đã tồn tại. Vui lòng chọn giá trị khác.',
  CATALOG_IN_USE: 'Bản ghi đang được sử dụng. Hãy kiểm tra thông số và các liên kết trước khi thay đổi.',
};
export function catalogError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const payload = error.response?.data;
    const code = payload?.error?.code;
    if (code === 'CATALOG_IN_USE' || code === 'VALIDATION_ERROR') return payload?.error?.message || 'Thông tin chưa hợp lệ. Kiểm tra các trường và thử lại.';
    if (code === 'MEDIA_STORAGE_UNAVAILABLE') return payload?.error?.message || 'Dịch vụ lưu trữ ảnh tạm thời không khả dụng. Vui lòng dùng địa chỉ ảnh.';
    if (typeof code === 'string' && messages[code]) return messages[code];
  }
  return getApiErrorMessage(error);
}
