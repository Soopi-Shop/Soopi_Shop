import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'soopi_cart_items';

export interface CartItem {
  productId: number;
  variantId: number;
  sku: string;
  variantName: string;
  productName: string;
  slug: string;
  salePrice: number;
  stockQuantity: number;
  imageUrl: string | null;
  quantity: number;
}

const EMPTY_CART: CartItem[] = [];

function readStorage(): CartItem[] {
  if (typeof window === 'undefined') return EMPTY_CART;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_CART;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((c): c is CartItem => Boolean(
          c && Number.isSafeInteger(c.variantId) && c.variantId > 0
          && Number.isSafeInteger(c.quantity) && c.quantity > 0,
        ))
      : EMPTY_CART;
  } catch {
    return EMPTY_CART;
  }
}

function writeStorage(items: CartItem[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

let cartItems: CartItem[] = readStorage();
const listeners = new Set<() => void>();

function emit(next: CartItem[]) {
  cartItems = next;
  writeStorage(next);
  listeners.forEach(listener => listener());
}

export function addToCart(
  item: Omit<CartItem, 'quantity'>,
  quantity = 1,
): { ok: true; quantity: number } | { ok: false; error: string } {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    return { ok: false, error: 'Số lượng thêm vào giỏ phải lớn hơn 0.' };
  }
  if (!Number.isSafeInteger(item.stockQuantity) || item.stockQuantity <= 0) {
    return { ok: false, error: 'Sản phẩm hiện đã hết hàng.' };
  }
  cartItems = readStorage();
  const existing = cartItems.find(c => c.variantId === item.variantId);
  const nextQuantity = (existing?.quantity ?? 0) + quantity;
  if (nextQuantity > item.stockQuantity) {
    return {
      ok: false,
      error: `Không thể thêm vượt quá tồn kho khả dụng (${item.stockQuantity} sản phẩm).`,
    };
  }
  if (existing) {
    emit(cartItems.map(c => c.variantId === item.variantId ? { ...c, ...item, quantity: nextQuantity } : c));
  } else {
    emit([...cartItems, { ...item, quantity: nextQuantity }]);
  }
  return { ok: true, quantity: nextQuantity };
}

export function clearCart() {
  emit([]);
}

export function useCart() {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => cartItems,
    () => EMPTY_CART,
  );
}
