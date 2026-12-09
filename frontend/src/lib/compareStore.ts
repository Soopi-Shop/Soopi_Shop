import { useSyncExternalStore } from 'react';

export const MIN_COMPARE_ITEMS = 2;
export const MAX_COMPARE_ITEMS = 4;
const STORAGE_KEY = 'soopi_compare_items';

export interface CompareItem {
  id: number;
  name: string;
  slug: string;
  categoryId: number;
  categoryName: string;
  brandName: string;
  primaryImageUrl: string | null;
  minSalePrice: number;
  inStock: boolean;
}

interface CompareState {
  items: CompareItem[];
  error: string | null;
}

const EMPTY_STATE: CompareState = { items: [], error: null };

function readStorage(): CompareItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is CompareItem => Boolean(item && typeof item.id === 'number' && typeof item.categoryId === 'number'))
      .slice(0, MAX_COMPARE_ITEMS);
  } catch {
    return [];
  }
}

function writeStorage(items: CompareItem[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

let state: CompareState = { items: readStorage(), error: null };
const listeners = new Set<() => void>();

function emit(next: CompareState) {
  state = next;
  writeStorage(next.items);
  listeners.forEach(listener => listener());
}

export function toggleCompareItem(item: CompareItem): { ok: boolean; error?: string } {
  const existing = state.items.some(i => i.id === item.id);
  if (existing) {
    emit({ items: state.items.filter(i => i.id !== item.id), error: null });
    return { ok: true };
  }
  if (state.items.length > 0 && state.items[0].categoryId !== item.categoryId) {
    const error = `Chỉ có thể so sánh các sản phẩm cùng danh mục (đang chọn: ${state.items[0].categoryName}, vừa chọn: ${item.categoryName}).`;
    emit({ ...state, error });
    return { ok: false, error };
  }
  if (state.items.length >= MAX_COMPARE_ITEMS) {
    const error = `Chỉ có thể so sánh tối đa ${MAX_COMPARE_ITEMS} sản phẩm cùng lúc.`;
    emit({ ...state, error });
    return { ok: false, error };
  }
  emit({ items: [...state.items, item], error: null });
  return { ok: true };
}

export function removeCompareItem(productId: number) {
  emit({ items: state.items.filter(i => i.id !== productId), error: null });
}

export function clearCompareItems() {
  emit({ items: [], error: null });
}

export function dismissCompareError() {
  if (state.error !== null) {
    emit({ ...state, error: null });
  }
}

export function getCompareSnapshot(): CompareState {
  return state;
}

export function useCompare() {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => EMPTY_STATE,
  );
}
