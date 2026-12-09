import { create } from 'zustand';
import { MAX_CART_ITEMS, createSyncId } from '../lib/cart';
import type { CartWarning, GuestCartEntry, ParsedCartError } from '../lib/cart';

export const GUEST_CART_STORAGE_KEY = 'soopi.guest_cart.v1';
export const GUEST_CART_SYNC_BATCH_KEY = 'soopi.guest_cart_sync_batch.v1';
export const GUEST_CART_ACKED_SYNC_IDS_KEY = 'soopi.guest_cart_acked_sync_ids.v1';
export const GUEST_CART_SYNC_LOCK_KEY = 'soopi.guest_cart_sync_lock.v1';
const MAX_ACKED_SYNC_IDS = 20;
const SYNC_LOCK_TTL_MS = 5_000;
const SYNC_LOCK_RETRY_MS = 10;
const SYNC_LOCK_MAX_WAIT_MS = 10_000;

export interface PendingSyncBatch {
  syncId: string;
  entries: GuestCartEntry[];
}

export interface AcknowledgeSyncResult {
  applied: boolean;
  remaining: GuestCartEntry[];
}

export interface GuestMutationResult {
  ok: boolean;
  availableStock?: number;
  currentInCart?: number;
  code?: string;
  message?: string;
}

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function normalizeEntries(raw: unknown): GuestCartEntry[] {
  if (!Array.isArray(raw)) return [];
  const merged = new Map<number, number>();
  for (const entry of raw) {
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
}

export function readStoredGuestEntries(): GuestCartEntry[] {
  if (!hasLocalStorage()) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(GUEST_CART_STORAGE_KEY);
    if (!raw) return [];
    return normalizeEntries(JSON.parse(raw));
  } catch {
    return [];
  }
}

function writeStoredEntries(entries: GuestCartEntry[]) {
  if (!hasLocalStorage()) {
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

export function readStoredPendingSyncBatch(): PendingSyncBatch | null {
  if (!hasLocalStorage()) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(GUEST_CART_SYNC_BATCH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { syncId?: unknown; entries?: unknown };
    if (!parsed || typeof parsed.syncId !== 'string' || !parsed.syncId.trim()) {
      return null;
    }
    const entries = normalizeEntries(parsed.entries);
    if (entries.length === 0) return null;
    return { syncId: parsed.syncId.trim(), entries };
  } catch {
    return null;
  }
}

function writeStoredPendingSyncBatch(batch: PendingSyncBatch | null) {
  if (!hasLocalStorage()) {
    return;
  }
  try {
    if (!batch || batch.entries.length === 0) {
      window.localStorage.removeItem(GUEST_CART_SYNC_BATCH_KEY);
    } else {
      window.localStorage.setItem(GUEST_CART_SYNC_BATCH_KEY, JSON.stringify(batch));
    }
  } catch {
    // Ignore storage quota / private mode failures; in-memory state still works.
  }
}

export function readStoredAckedSyncIds(): string[] {
  if (!hasLocalStorage()) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(GUEST_CART_ACKED_SYNC_IDS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .slice(-MAX_ACKED_SYNC_IDS);
  } catch {
    return [];
  }
}

function writeStoredAckedSyncIds(ids: string[]) {
  if (!hasLocalStorage()) {
    return;
  }
  try {
    if (ids.length === 0) {
      window.localStorage.removeItem(GUEST_CART_ACKED_SYNC_IDS_KEY);
    } else {
      window.localStorage.setItem(GUEST_CART_ACKED_SYNC_IDS_KEY, JSON.stringify(ids.slice(-MAX_ACKED_SYNC_IDS)));
    }
  } catch {
    // Ignore storage quota / private mode failures; in-memory state still works.
  }
}

function appendAckedSyncId(existing: string[], syncId: string): string[] {
  if (existing.includes(syncId)) return existing;
  return [...existing, syncId].slice(-MAX_ACKED_SYNC_IDS);
}

interface WebLockManagerLike {
  request<T>(name: string, callback: () => Promise<T> | T): Promise<T>;
}

interface StorageLockRecord {
  owner: string;
  expiresAt: number;
}

type LockAcquireStatus = 'acquired' | 'busy' | 'unavailable';

let lockOwnerSeq = 0;
let inProcessFallbackChain: Promise<void> = Promise.resolve();
const localLockReleaseListeners = new Set<() => void>();

function createLockOwner(): string {
  lockOwnerSeq += 1;
  return `${createSyncId()}-${lockOwnerSeq}`;
}

function getWebLocks(): WebLockManagerLike | null {
  const nav = typeof window !== 'undefined' && window.navigator
    ? window.navigator
    : typeof navigator !== 'undefined'
      ? navigator
      : undefined;
  if (nav && 'locks' in nav && nav.locks && typeof nav.locks.request === 'function') {
    return nav.locks as WebLockManagerLike;
  }
  return null;
}

function readStorageLock(): StorageLockRecord | null {
  if (!hasLocalStorage()) return null;
  try {
    const raw = window.localStorage.getItem(GUEST_CART_SYNC_LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { owner?: unknown; expiresAt?: unknown };
    if (
      !parsed ||
      typeof parsed.owner !== 'string' ||
      !parsed.owner ||
      typeof parsed.expiresAt !== 'number' ||
      !Number.isFinite(parsed.expiresAt)
    ) {
      return null;
    }
    return { owner: parsed.owner, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

function tryAcquireStorageLock(owner: string): LockAcquireStatus {
  if (!hasLocalStorage()) return 'unavailable';
  const now = Date.now();
  const existing = readStorageLock();
  if (existing && existing.expiresAt > now && existing.owner !== owner) {
    return 'busy';
  }
  try {
    window.localStorage.setItem(
      GUEST_CART_SYNC_LOCK_KEY,
      JSON.stringify({ owner, expiresAt: now + SYNC_LOCK_TTL_MS }),
    );
    const confirmed = readStorageLock();
    return confirmed !== null && confirmed.owner === owner ? 'acquired' : 'busy';
  } catch {
    return 'unavailable';
  }
}

function notifyLocalLockReleased() {
  const listeners = [...localLockReleaseListeners];
  localLockReleaseListeners.clear();
  for (const notify of listeners) {
    notify();
  }
}

function releaseStorageLock(owner: string) {
  if (!hasLocalStorage()) {
    notifyLocalLockReleased();
    return;
  }
  try {
    const existing = readStorageLock();
    if (existing && existing.owner === owner) {
      window.localStorage.removeItem(GUEST_CART_SYNC_LOCK_KEY);
    }
  } catch {
    // Ignore storage removal errors; lock TTL guarantees eventual release.
  } finally {
    notifyLocalLockReleased();
  }
}

function waitForStorageLockRelease(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      localLockReleaseListeners.delete(finish);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('storage', onStorage);
      }
      resolve();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === GUEST_CART_SYNC_LOCK_KEY) {
        finish();
      }
    };
    const timer = setTimeout(finish, delayMs);
    localLockReleaseListeners.add(finish);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', onStorage);
    }
  });
}

async function withInProcessLock<T>(task: () => T): Promise<T> {
  const prev = inProcessFallbackChain;
  let release!: () => void;
  inProcessFallbackChain = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return task();
  } finally {
    release();
  }
}

/**
 * Serializes cross-tab guest cart sync batch creation (`beginSyncBatch`) and acknowledgment
 * (`acknowledgeSyncBatch`) under one shared lock so no tab can read intermediate localStorage
 * writes (e.g. an acked syncId paired with un-decremented entries) or generate duplicate syncIds.
 *
 * Uses the browser Web Locks API (`navigator.locks`) when available and falls back to a
 * lease-based `localStorage` mutex (`GUEST_CART_SYNC_LOCK_KEY`) in non-secure / JSDOM environments.
 */
async function withCrossTabSyncLock<T>(task: () => T): Promise<T> {
  const webLocks = getWebLocks();
  if (webLocks) {
    let taskEntered = false;
    try {
      return await webLocks.request(GUEST_CART_SYNC_LOCK_KEY, () => {
        taskEntered = true;
        return task();
      });
    } catch (err) {
      if (taskEntered) {
        throw err;
      }
      // Fall back to localStorage lock if Web Locks is unavailable in this context (e.g. SecurityError).
    }
  }

  const owner = createLockOwner();
  const deadline = Date.now() + SYNC_LOCK_MAX_WAIT_MS;
  while (Date.now() < deadline) {
    const status = tryAcquireStorageLock(owner);
    if (status === 'acquired') {
      try {
        return task();
      } finally {
        releaseStorageLock(owner);
      }
    }
    if (status === 'unavailable') {
      return withInProcessLock(task);
    }
    await waitForStorageLockRelease(SYNC_LOCK_RETRY_MS);
  }

  const finalStatus = tryAcquireStorageLock(owner);
  if (finalStatus === 'acquired') {
    try {
      return task();
    } finally {
      releaseStorageLock(owner);
    }
  }
  if (finalStatus === 'unavailable') {
    return withInProcessLock(task);
  }
  throw new Error('Không thể đồng bộ giỏ hàng do tab khác đang giữ khóa quá lâu. Vui lòng thử lại.');
}

function mergeWarnings(existing: CartWarning[], incoming: CartWarning[]): CartWarning[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((w) => `${w.variantId}:${w.code}:${w.message}`));
  const combined = [...existing];
  for (const warning of incoming) {
    const key = `${warning.variantId}:${warning.code}:${warning.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(warning);
    }
  }
  return combined;
}

function subtractAcknowledgedEntries(latest: GuestCartEntry[], acknowledged: GuestCartEntry[]): GuestCartEntry[] {
  const ackByVariant = new Map<number, number>();
  for (const item of acknowledged) {
    ackByVariant.set(item.variantId, (ackByVariant.get(item.variantId) ?? 0) + item.quantity);
  }
  const remaining: GuestCartEntry[] = [];
  for (const item of latest) {
    const acked = ackByVariant.get(item.variantId) ?? 0;
    const left = item.quantity - acked;
    if (left > 0) {
      remaining.push({ variantId: item.variantId, quantity: left });
    }
  }
  return remaining;
}

function batchStillApplicable(batch: PendingSyncBatch | null, current: GuestCartEntry[]): batch is PendingSyncBatch {
  if (!batch || batch.entries.length === 0 || current.length === 0) return false;
  const currentByVariant = new Map(current.map((e) => [e.variantId, e.quantity]));
  return batch.entries.some((item) => (currentByVariant.get(item.variantId) ?? 0) > 0);
}

interface GuestCartState {
  entries: GuestCartEntry[];
  pendingSyncBatch: PendingSyncBatch | null;
  ackedSyncIds: string[];
  syncing: boolean;
  syncFailed: boolean;
  syncError: ParsedCartError | null;
  persistentWarnings: CartWarning[];
  addEntry: (variantId: number, quantity: number, availableStock: number) => GuestMutationResult;
  setEntryQuantity: (variantId: number, quantity: number, availableStock?: number) => GuestMutationResult;
  removeEntry: (variantId: number) => void;
  pruneVariants: (variantIds: number[], warnings?: CartWarning[]) => void;
  replaceEntries: (entries: GuestCartEntry[]) => void;
  syncFromStorage: () => void;
  beginSyncBatch: () => Promise<PendingSyncBatch | null>;
  acknowledgeSyncBatch: (batch: PendingSyncBatch, warnings?: CartWarning[]) => Promise<AcknowledgeSyncResult>;
  markSyncFailed: (error: ParsedCartError) => void;
  setSyncState: (syncing: boolean, syncFailed?: boolean) => void;
  setPersistentWarnings: (warnings: CartWarning[]) => void;
  clearPersistentWarnings: () => void;
  clear: () => void;
}

export const createGuestCartStore = () => create<GuestCartState>((set, get) => ({
  entries: readStoredGuestEntries(),
  pendingSyncBatch: readStoredPendingSyncBatch(),
  ackedSyncIds: readStoredAckedSyncIds(),
  syncing: false,
  syncFailed: false,
  syncError: null,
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
    set({ entries: next, syncFailed: false, syncError: null });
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
    set({ entries: next, syncFailed: false, syncError: null });
    return { ok: true };
  },

  removeEntry: (variantId) => {
    const next = get().entries.filter((item) => item.variantId !== variantId);
    writeStoredEntries(next);
    if (next.length === 0 && !get().syncing) {
      writeStoredPendingSyncBatch(null);
      set({ entries: next, pendingSyncBatch: null, syncFailed: false, syncError: null });
      return;
    }
    set({ entries: next });
  },

  pruneVariants: (variantIds, warnings = []) => {
    if (variantIds.length === 0) return;
    const drop = new Set(variantIds);
    const current = get().entries;
    const next = current.filter((item) => !drop.has(item.variantId));
    if (next.length === current.length) return;
    writeStoredEntries(next);
    if (next.length === 0 && !get().syncing) {
      writeStoredPendingSyncBatch(null);
    }
    set((state) => ({
      entries: next,
      pendingSyncBatch: next.length === 0 && !state.syncing ? null : state.pendingSyncBatch,
      persistentWarnings: warnings.length > 0 ? mergeWarnings(state.persistentWarnings, warnings) : state.persistentWarnings,
    }));
  },

  replaceEntries: (entries) => {
    const normalized = normalizeEntries(entries);
    writeStoredEntries(normalized);
    writeStoredPendingSyncBatch(null);
    set({ entries: normalized, pendingSyncBatch: null, syncing: false, syncFailed: false, syncError: null });
  },

  syncFromStorage: () => {
    const storedEntries = readStoredGuestEntries();
    const storedBatch = readStoredPendingSyncBatch();
    const storedAcked = readStoredAckedSyncIds();
    set((state) => ({
      entries: storedEntries,
      pendingSyncBatch: storedEntries.length === 0 ? null : storedBatch,
      ackedSyncIds: storedAcked,
      syncFailed: storedEntries.length === 0 ? false : state.syncFailed,
      syncError: storedEntries.length === 0 ? null : state.syncError,
    }));
  },

  beginSyncBatch: async () => {
    if (get().syncing) {
      return null;
    }
    return withCrossTabSyncLock(() => {
      if (get().syncing) {
        return null;
      }
      const latestEntries = hasLocalStorage() ? readStoredGuestEntries() : get().entries;
      const storedBatch = hasLocalStorage() ? readStoredPendingSyncBatch() : get().pendingSyncBatch;
      const ackedIds = hasLocalStorage() ? readStoredAckedSyncIds() : get().ackedSyncIds;
      if (latestEntries.length === 0) {
        writeStoredPendingSyncBatch(null);
        set({
          entries: [],
          pendingSyncBatch: null,
          ackedSyncIds: ackedIds,
          syncing: false,
          syncFailed: false,
          syncError: null,
        });
        return null;
      }

      const existingBatch = storedBatch && !ackedIds.includes(storedBatch.syncId) ? storedBatch : null;
      const batch: PendingSyncBatch = batchStillApplicable(existingBatch, latestEntries)
        ? existingBatch
        : {
            syncId: createSyncId(),
            entries: latestEntries.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
          };

      writeStoredPendingSyncBatch(batch);
      set({
        entries: latestEntries,
        pendingSyncBatch: batch,
        ackedSyncIds: ackedIds,
        syncing: true,
        syncFailed: false,
        syncError: null,
      });
      return batch;
    });
  },

  acknowledgeSyncBatch: async (batch, warnings = []) => {
    return withCrossTabSyncLock(() => {
      // Re-read localStorage under the shared cross-tab lock so concurrent cross-tab edits,
      // batch creations, and acknowledgments observe a consistent snapshot.
      const latestEntries = hasLocalStorage() ? readStoredGuestEntries() : get().entries;
      const currentPending = hasLocalStorage() ? readStoredPendingSyncBatch() : get().pendingSyncBatch;
      const ackedIds = hasLocalStorage() ? readStoredAckedSyncIds() : get().ackedSyncIds;

      const alreadyAcked = ackedIds.includes(batch.syncId);
      const isCurrentPending = currentPending !== null && currentPending.syncId === batch.syncId;
      if (alreadyAcked || !isCurrentPending) {
        // Another tab already acknowledged this syncId (and may already have started a newer batch).
        // Never subtract its quantities a second time or overwrite newer pending state.
        set((state) => ({
          entries: latestEntries,
          pendingSyncBatch: currentPending,
          ackedSyncIds: ackedIds,
          syncing: false,
          syncFailed: false,
          syncError: null,
          persistentWarnings: mergeWarnings(state.persistentWarnings, warnings),
        }));
        return { applied: false, remaining: latestEntries };
      }

      const nextAckedIds = appendAckedSyncId(ackedIds, batch.syncId);
      const remaining = subtractAcknowledgedEntries(latestEntries, batch.entries);
      // Persist updated entries before recording ackedSyncIds and clearing pendingBatch, all inside
      // the shared cross-tab lock, so no tab can observe an acked syncId alongside stale entries.
      writeStoredEntries(remaining);
      writeStoredAckedSyncIds(nextAckedIds);
      writeStoredPendingSyncBatch(null);
      set((state) => ({
        entries: remaining,
        pendingSyncBatch: null,
        ackedSyncIds: nextAckedIds,
        syncing: false,
        syncFailed: false,
        syncError: null,
        persistentWarnings: mergeWarnings(state.persistentWarnings, warnings),
      }));
      return { applied: true, remaining };
    });
  },

  markSyncFailed: (error) => {
    set({ syncing: false, syncFailed: true, syncError: error });
  },

  setSyncState: (syncing, syncFailed = false) => {
    set((state) => ({
      syncing,
      syncFailed,
      syncError: syncFailed ? state.syncError : null,
    }));
  },

  setPersistentWarnings: (warnings) => {
    set({ persistentWarnings: warnings });
  },

  clearPersistentWarnings: () => {
    set({ persistentWarnings: [] });
  },

  clear: () => {
    writeStoredEntries([]);
    writeStoredPendingSyncBatch(null);
    writeStoredAckedSyncIds([]);
    set({
      entries: [],
      pendingSyncBatch: null,
      ackedSyncIds: [],
      syncing: false,
      syncFailed: false,
      syncError: null,
    });
  },
}));

export const useGuestCartStore = createGuestCartStore();

export const guestCartTotalItems = (entries: GuestCartEntry[]) =>
  entries.reduce((sum, item) => sum + item.quantity, 0);
