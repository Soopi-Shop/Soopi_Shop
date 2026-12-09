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
    return Array.isArray(parsed) ? parsed : EMPTY_CART;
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

export function addToCart(item: Omit<CartItem, 'quantity'>, quantity = 1) {
  const existing = cartItems.find(c => c.variantId === item.variantId);
  if (existing) {
    emit(cartItems.map(c => c.variantId === item.variantId ? { ...c, quantity: c.quantity + quantity } : c));
  } else {
    emit([...cartItems, { ...item, quantity }]);
  }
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
