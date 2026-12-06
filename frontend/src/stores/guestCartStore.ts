import { create } from 'zustand';
import { MAX_CART_ITEMS } from '../lib/cart';
import type { CartWarning, GuestCartEntry } from '../lib/cart';

export const GUEST_CART_STORAGE_KEY = 'soopi.guest_cart.v1';

export interface GuestMutationResult {
  ok: boolean;
  availableStock?: number;
  currentInCart?: number;
  code?: string;
  message?: string;
}

export function readStoredGuestEntries(): GuestCartEntry[] {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(GUEST_CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const merged = new Map<number, number>();
    for (const entry of parsed) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof (entry as { variantId?: unknown }).variantId === 'number' &&
        typeof (entry as { quantity?: unknown }).quantity === 'number'
      ) {
        const variantId = Math.trunc((entry as { variantId: number }).variantId);
        const quantity = Math.trunc((entry as { quantity: number }).quantity);
        if (variantId > 0 && quantity > 0) {
          if (!merged.has(variantId) && merged.size >= MAX_CART_ITEMS) continue;
          merged.set(variantId, (merged.get(variantId) ?? 0) + quantity);
        }
      }
    }
    return [...merged.entries()].map(([variantId, quantity]) => ({ variantId, quantity }));
  } catch {
    return [];
  }
}

function writeStoredEntries(entries: GuestCartEntry[]) {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }
  try {
    if (entries.length === 0) {
      window.localStorage.removeItem(GUEST_CART_STORAGE_KEY);
    } else {
      window.localStorage.setItem(GUEST_CART_STORAGE_KEY, JSON.stringify(entries));
    }
  } catch {
    // Ignore storage quota / private mode failures; in-memory state still works.
  }
}

interface GuestCartState {
  entries: GuestCartEntry[];
  syncing: boolean;
  syncFailed: boolean;
  persistentWarnings: CartWarning[];
  addEntry: (variantId: number, quantity: number, availableStock: number) => GuestMutationResult;
  setEntryQuantity: (variantId: number, quantity: number, availableStock?: number) => GuestMutationResult;
  removeEntry: (variantId: number) => void;
  pruneVariants: (variantIds: number[], warnings?: CartWarning[]) => void;
  replaceEntries: (entries: GuestCartEntry[]) => void;
  syncFromStorage: () => void;
  setSyncState: (syncing: boolean, syncFailed?: boolean) => void;
  setPersistentWarnings: (warnings: CartWarning[]) => void;
  clearPersistentWarnings: () => void;
  clear: () => void;
}

export const useGuestCartStore = create<GuestCartState>((set, get) => ({
  entries: readStoredGuestEntries(),
  syncing: false,
  syncFailed: false,
  persistentWarnings: [],

  addEntry: (variantId, quantity, availableStock) => {
    if (!Number.isInteger(variantId) || variantId <= 0 || !Number.isInteger(quantity) || quantity <= 0) {
      return { ok: false, code: 'VALIDATION_ERROR', message: 'Số lượng phải là số nguyên lớn hơn 0.' };
    }
    if (availableStock <= 0) {
      return { ok: false, code: 'CART_EXCEEDS_STOCK', availableStock: 0, message: 'Sản phẩm hiện đã hết hàng.' };
    }
    const current = get().entries;
    const existing = current.find((item) => item.variantId === variantId);
    if (!existing && current.length >= MAX_CART_ITEMS) {
      return {
        ok: false,
        code: 'CART_LIMIT_EXCEEDED',
        message: `Giỏ hàng chỉ chứa tối đa ${MAX_CART_ITEMS} loại sản phẩm.`,
      };
    }
    const existingQty = existing?.quantity ?? 0;
    const nextQuantity = existingQty + quantity;
    if (nextQuantity > availableStock) {
      const message = existingQty >= availableStock
        ? `Bạn đã có tối đa ${availableStock} sản phẩm này trong giỏ (kho chỉ còn ${availableStock}).`
        : existingQty > 0
          ? `Bạn đang có ${existingQty} sản phẩm trong giỏ; kho chỉ còn tối đa ${availableStock} sản phẩm.`
          : `Chỉ còn ${availableStock} sản phẩm trong kho.`;
      return {
        ok: false,
        code: 'CART_EXCEEDS_STOCK',
        availableStock,
        currentInCart: existingQty,
        message,
      };
    }
    const next = existing
      ? current.map((item) => (item.variantId === variantId ? { ...item, quantity: nextQuantity } : item))
      : [...current, { variantId, quantity }];
    writeStoredEntries(next);
    set({ entries: next, syncFailed: false });
    return { ok: true };
  },

  setEntryQuantity: (variantId, quantity, availableStock) => {
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return { ok: false, code: 'VALIDATION_ERROR', message: 'Số lượng phải là số nguyên lớn hơn 0.' };
    }
    if (availableStock !== undefined && availableStock <= 0) {
      return { ok: false, code: 'CART_EXCEEDS_STOCK', availableStock: 0, message: 'Sản phẩm hiện đã hết hàng.' };
    }
    if (availableStock !== undefined && quantity > availableStock) {
      return {
        ok: false,
        code: 'CART_EXCEEDS_STOCK',
        availableStock,
        message: `Chỉ còn ${availableStock} sản phẩm trong kho.`,
      };
    }
    const current = get().entries;
    if (!current.some((item) => item.variantId === variantId)) {
      return { ok: false, code: 'CART_ITEM_NOT_FOUND', message: 'Sản phẩm không còn trong giỏ hàng.' };
    }
    const next = current.map((item) => (item.variantId === variantId ? { ...item, quantity } : item));
    writeStoredEntries(next);
    set({ entries: next, syncFailed: false });
    return { ok: true };
  },

  removeEntry: (variantId) => {
    const next = get().entries.filter((item) => item.variantId !== variantId);
    writeStoredEntries(next);
    set({ entries: next });
  },

  pruneVariants: (variantIds, warnings = []) => {
    if (variantIds.length === 0) return;
    const drop = new Set(variantIds);
    const current = get().entries;
    const next = current.filter((item) => !drop.has(item.variantId));
    if (next.length === current.length) return;
    writeStoredEntries(next);
    set((state) => ({
      entries: next,
      persistentWarnings: warnings.length > 0 ? warnings : state.persistentWarnings,
    }));
  },

  replaceEntries: (entries) => {
    writeStoredEntries(entries);
    set({ entries, syncFailed: false });
  },

  syncFromStorage: () => {
    set({ entries: readStoredGuestEntries() });
  },

  setSyncState: (syncing, syncFailed = false) => {
    set({ syncing, syncFailed });
  },

  setPersistentWarnings: (warnings) => {
    set({ persistentWarnings: warnings });
  },

  clearPersistentWarnings: () => {
    set({ persistentWarnings: [] });
  },

  clear: () => {
    writeStoredEntries([]);
    set({ entries: [], syncing: false, syncFailed: false });
  },
}));

export const guestCartTotalItems = (entries: GuestCartEntry[]) =>
  entries.reduce((sum, item) => sum + item.quantity, 0);
