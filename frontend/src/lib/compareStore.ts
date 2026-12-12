import { useSyncExternalStore } from 'react';

export const MIN_COMPARE_ITEMS = 2;
export const MAX_COMPARE_ITEMS = 4;
const STORAGE_KEY = 'soopi_compare_items';
const LOCK_KEY = 'soopi_compare_lock';
const LOCK_TTL_MS = 500;
const LOCK_MAX_ATTEMPTS = 5;

function withCompareLock<T>(operation: () => T): T {
  if (typeof window === 'undefined') return operation();
  const storage = window.localStorage;
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let acquired = false;
  let value = '';

  for (let attempt = 0; attempt < LOCK_MAX_ATTEMPTS; attempt++) {
    try {
      const now = Date.now();
      const existing = storage.getItem(LOCK_KEY);
      if (existing) {
        const [, expiryRaw] = existing.split(':');
        const expiry = Number(expiryRaw);
        if (Number.isFinite(expiry) && expiry > now) {
          continue;
        }
      }
      value = `${token}:${now + LOCK_TTL_MS}`;
      storage.setItem(LOCK_KEY, value);
      if (storage.getItem(LOCK_KEY) === value) {
        acquired = true;
        break;
      }
    } catch {
      break;
    }
  }

  try {
    return operation();
  } finally {
    if (acquired) {
      try {
        if (storage.getItem(LOCK_KEY) === value) {
          storage.removeItem(LOCK_KEY);
        }
      } catch {
        // Ignore storage errors on unlock
      }
    }
  }
}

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
    const seenIds = new Set<number>();
    const valid: CompareItem[] = [];
    let expectedCategoryId: number | null = null;
    for (const item of parsed) {
      if (
        !item
        || !Number.isSafeInteger(item.id) || item.id <= 0
        || !Number.isSafeInteger(item.categoryId) || item.categoryId <= 0
      ) {
        continue;
      }
      if (seenIds.has(item.id)) continue;
      if (expectedCategoryId === null) expectedCategoryId = item.categoryId;
      if (item.categoryId !== expectedCategoryId) continue;
      seenIds.add(item.id);
      valid.push(item as CompareItem);
      if (valid.length >= MAX_COMPARE_ITEMS) break;
    }
    return valid;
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

function emit(next: CompareState, persist = true) {
  state = next;
  if (persist) {
    writeStorage(next.items);
  }
  listeners.forEach(listener => listener());
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === STORAGE_KEY) {
      emit({ items: readStorage(), error: null }, false);
    }
  });
}

export function toggleCompareItem(item: CompareItem): { ok: boolean; error?: string } {
  return withCompareLock(() => {
    const currentItems = readStorage();
    const existing = currentItems.some(i => i.id === item.id);
    if (existing) {
      emit({ items: currentItems.filter(i => i.id !== item.id), error: null });
      return { ok: true };
    }
    if (currentItems.length > 0 && currentItems[0].categoryId !== item.categoryId) {
      const error = `Chỉ có thể so sánh các sản phẩm cùng danh mục (đang chọn: ${currentItems[0].categoryName}, vừa chọn: ${item.categoryName}).`;
      emit({ items: currentItems, error }, false);
      return { ok: false, error };
    }
    if (currentItems.length >= MAX_COMPARE_ITEMS) {
      const error = `Chỉ có thể so sánh tối đa ${MAX_COMPARE_ITEMS} sản phẩm cùng lúc.`;
      emit({ items: currentItems, error }, false);
      return { ok: false, error };
    }
    emit({ items: [...currentItems, item], error: null });
    return { ok: true };
  });
}

export function removeCompareItem(productId: number) {
  withCompareLock(() => {
    const currentItems = readStorage();
    emit({ items: currentItems.filter(i => i.id !== productId), error: null });
  });
}

export function clearCompareItems() {
  withCompareLock(() => {
    emit({ items: [], error: null });
  });
}

export function replaceCompareItems(items: CompareItem[]) {
  withCompareLock(() => {
    let categoryId: number | null = null;
    const seenIds = new Set<number>();
    const next: CompareItem[] = [];
    for (const item of items) {
      if (!item || !Number.isSafeInteger(item.id) || item.id <= 0
        || !Number.isSafeInteger(item.categoryId) || item.categoryId <= 0
        || seenIds.has(item.id)) continue;
      if (categoryId === null) categoryId = item.categoryId;
      if (item.categoryId !== categoryId) continue;
      seenIds.add(item.id);
      next.push(item);
      if (next.length >= MAX_COMPARE_ITEMS) break;
    }
    emit({ items: next, error: null });
  });
}

export function dismissCompareError() {
  if (state.error !== null) {
    emit({ ...state, error: null }, false);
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
