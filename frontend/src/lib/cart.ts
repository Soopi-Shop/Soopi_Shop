import axios from 'axios';
import api from './axios';
import { getApiErrorMessage } from './apiFeedback';

export const MAX_CART_ITEMS = 50;
export const MAX_JAVA_INT = 2_147_483_647;

export interface CartItem {
  cartItemId: number;
  variantId: number;
  productId: number;
  productName: string;
  productSlug: string;
  variantName: string;
  sku: string;
  listPrice: number;
  salePrice: number;
  quantity: number;
  availableStock: number;
  lineListTotal: number;
  lineDiscount: number;
  lineSubtotal: number;
  imageUrl: string | null;
  available: boolean;
  statusMessage: string | null;
}

export interface CartWarning {
  variantId: number;
  code: string;
  message: string;
  availableStock: number | null;
}

export interface CartData {
  cartId: number | null;
  items: CartItem[];
  originalSubtotal: number;
  productDiscount: number;
  subtotalAmount: number;
  totalItems: number;
  hasUnavailableItems: boolean;
  warnings: CartWarning[];
}

export interface GuestCartEntry {
  variantId: number;
  quantity: number;
}

export interface ProductVariantOption {
  id: number;
  productId: number;
  productName: string;
  productSlug: string;
  sku: string;
  variantName: string;
  listPrice: number;
  salePrice: number;
  stockQuantity: number;
  imageUrl: string | null;
}

export interface ParsedCartError {
  code: string | null;
  message: string;
  availableStock: number | null;
  currentInCart?: number | null;
}

export const EMPTY_CART: CartData = {
  cartId: null,
  items: [],
  originalSubtotal: 0,
  productDiscount: 0,
  subtotalAmount: 0,
  totalItems: 0,
  hasUnavailableItems: false,
  warnings: [],
};

export type ParsedQuantity =
  | { ok: true; value: number }
  | { ok: false; reason: 'invalid' | 'overflow' };

/** Strictly accepts base-10 positive integers (rejects decimals, negatives, trailing text and 32-bit overflow). */
export function parsePositiveInt(raw: string): ParsedQuantity {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, reason: 'invalid' };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 1) {
    return { ok: false, reason: value === 0 ? 'invalid' : 'overflow' };
  }
  if (value > MAX_JAVA_INT) {
    return { ok: false, reason: 'overflow' };
  }
  return { ok: true, value };
}

export function isSafeImageUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && (/^https?:\/\//i.test(url) || url.startsWith('/'));
}

type TokenGetter = () => Promise<string | null>;

async function authorization(getToken: TokenGetter) {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập để sử dụng giỏ hàng.');
  return { Authorization: `Bearer ${token}` };
}

export async function fetchCart(getToken: TokenGetter, signal?: AbortSignal): Promise<CartData> {
  const response = await api.get<{ data: CartData }>('/cart', {
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

export async function addCartItem(getToken: TokenGetter, variantId: number, quantity: number): Promise<CartData> {
  const response = await api.post<{ data: CartData }>(
    '/cart/items',
    { variantId, quantity },
    { headers: await authorization(getToken), notifyOnError: false },
  );
  return response.data.data;
}

export async function updateCartItem(getToken: TokenGetter, cartItemId: number, quantity: number): Promise<CartData> {
  const response = await api.patch<{ data: CartData }>(
    `/cart/items/${cartItemId}`,
    { quantity },
    { headers: await authorization(getToken), notifyOnError: false },
  );
  return response.data.data;
}

export async function removeCartItem(getToken: TokenGetter, cartItemId: number): Promise<CartData> {
  const response = await api.delete<{ data: CartData }>(`/cart/items/${cartItemId}`, {
    headers: await authorization(getToken),
    notifyOnError: false,
  });
  return response.data.data;
}

export function createSyncId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `sync-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function syncGuestCart(
  getToken: TokenGetter,
  items: GuestCartEntry[],
  syncId: string = createSyncId(),
): Promise<CartData> {
  const response = await api.post<{ data: CartData }>(
    '/cart/sync',
    { syncId, items },
    { headers: await authorization(getToken), notifyOnError: false },
  );
  return response.data.data;
}

export async function quoteGuestCart(items: GuestCartEntry[], signal?: AbortSignal): Promise<CartData> {
  if (items.length === 0) return EMPTY_CART;
  const response = await api.post<{ data: CartData }>(
    '/cart/quote',
    { items },
    { signal, notifyOnError: false },
  );
  return response.data.data;
}

export async function fetchProductVariants(productId: number, signal?: AbortSignal): Promise<ProductVariantOption[]> {
  const response = await api.get<{ data: ProductVariantOption[] }>(`/products/${productId}/variants`, {
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

/** Branches on backend error.code per SOOPI-API-CON-01 Table 51 instead of fragile message matching. */
export function parseCartError(error: unknown): ParsedCartError {
  if (axios.isAxiosError(error)) {
    const apiError = error.response?.data?.error;
    const code = typeof apiError?.code === 'string' ? apiError.code : null;
    const rawStock = apiError?.metadata?.availableStock;
    const availableStock = typeof rawStock === 'number' && Number.isFinite(rawStock) ? rawStock : null;
    const rawInCart = apiError?.metadata?.currentInCart;
    const currentInCart = typeof rawInCart === 'number' && Number.isFinite(rawInCart) ? rawInCart : null;

    if (code === 'CART_EXCEEDS_STOCK') {
      let message: string;
      if (availableStock === 0) {
        message = 'Sản phẩm hiện đã hết hàng.';
      } else if (availableStock !== null && currentInCart !== null && currentInCart >= availableStock) {
        message = `Bạn đã có tối đa ${availableStock} sản phẩm này trong giỏ (kho chỉ còn ${availableStock}).`;
      } else if (availableStock !== null && currentInCart !== null && currentInCart > 0) {
        message = `Bạn đang có ${currentInCart} sản phẩm trong giỏ; kho chỉ còn tối đa ${availableStock} sản phẩm.`;
      } else if (availableStock !== null) {
        message = `Chỉ còn ${availableStock} sản phẩm trong kho.`;
      } else {
        message = 'Số lượng đặt vượt quá tồn kho hiện có.';
      }
      return { code, message, availableStock, currentInCart };
    }
    if (code === 'CART_ITEM_INACTIVE') {
      return { code, message: 'Sản phẩm này đã ngừng kinh doanh.', availableStock: 0 };
    }
    if (code === 'CART_LIMIT_EXCEEDED') {
      return { code, message: `Giỏ hàng chỉ chứa tối đa ${MAX_CART_ITEMS} loại sản phẩm.`, availableStock: null };
    }
    if (code === 'CART_ITEM_NOT_FOUND') {
      return { code, message: 'Sản phẩm không còn trong giỏ hàng. Vui lòng tải lại.', availableStock: null };
    }
    if (code === 'CATALOG_NOT_FOUND') {
      return { code, message: 'Không tìm thấy biến thể sản phẩm.', availableStock: null };
    }
    if (code === 'AUTH_FORBIDDEN') {
      return { code, message: 'Chỉ tài khoản khách hàng (Customer) mới có thể sử dụng giỏ hàng.', availableStock: null };
    }
    if (code === 'AUTH_ACCOUNT_LOCKED') {
      return { code, message: 'Tài khoản của bạn đang bị khóa. Vui lòng liên hệ hỗ trợ.', availableStock: null };
    }
    if (code === 'VALIDATION_ERROR') {
      const message = typeof apiError?.message === 'string' ? apiError.message : 'Số lượng không hợp lệ.';
      return { code, message, availableStock: null };
    }
  }
  if (error instanceof Error && error.message && !axios.isAxiosError(error)) {
    return { code: null, message: error.message, availableStock: null };
  }
  return { code: null, message: getApiErrorMessage(error), availableStock: null };
}
