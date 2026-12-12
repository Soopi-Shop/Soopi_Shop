import { create } from 'zustand';
import { MAX_CART_ITEMS, createSyncId } from '../lib/cart';
import type { CartWarning, GuestCartEntry, ParsedCartError } from '../lib/cart';

export const GUEST_CART_STORAGE_KEY = 'soopi.guest_cart.v1';
export const GUEST_CART_SYNC_BATCH_KEY = 'soopi.guest_cart_sync_batch.v1';
export const GUEST_CART_ACKED_SYNC_IDS_KEY = 'soopi.guest_cart_acked_sync_ids.v1';
export const GUEST_CART_SYNC_LOCK_KEY = 'soopi.guest_cart_sync_lock.v1';
export const GUEST_CART_SYNC_LOCK_TURN_KEY = 'soopi.guest_cart_sync_lock_turn.v1';
export const GUEST_CART_SYNC_LOCK_REQ_PREFIX = 'soopi.guest_cart_sync_lock_req.v1.';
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

type LamportAcquireStatus = 'acquired' | 'unavailable' | 'timeout';

let lockOwnerSeq = 0;
let inProcessFallbackChain: Promise<void> = Promise.resolve();
const localLockReleaseListeners = new Set<() => void>();

function createLockOwner(): string {
  lockOwnerSeq += 1;
  return `${createSyncId()}-${lockOwnerSeq}`;
}

function reqKey(owner: string): string {
  return `${GUEST_CART_SYNC_LOCK_REQ_PREFIX}${owner}`;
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

function readLockRecord(key: string): StorageLockRecord | null {
  if (!hasLocalStorage()) return null;
  try {
    const raw = window.localStorage.getItem(key);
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

function readValidLockRecord(key: string): StorageLockRecord | null {
  const record = readLockRecord(key);
  if (!record || record.expiresAt <= Date.now()) {
    return null;
  }
  return record;
}

function writeLockRecord(key: string, owner: string): boolean {
  if (!hasLocalStorage()) return false;
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ owner, expiresAt: Date.now() + SYNC_LOCK_TTL_MS }),
    );
    return true;
  } catch {
    return false;
  }
}

function removeKeyQuietly(key: string) {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage removal errors; TTL guarantees recovery.
  }
}

function notifyLocalLockReleased() {
  const listeners = [...localLockReleaseListeners];
  localLockReleaseListeners.clear();
  for (const notify of listeners) {
    notify();
  }
}

function hasOtherActiveRequest(selfOwner: string): boolean {
  if (!hasLocalStorage()) return false;
  const selfKey = reqKey(selfOwner);
  const now = Date.now();
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(GUEST_CART_SYNC_LOCK_REQ_PREFIX) && key !== selfKey) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      const record = readLockRecord(key);
      if (record && record.expiresAt > now) {
        return true;
      }
      if (record && record.expiresAt <= now) {
        removeKeyQuietly(key);
      }
    }
  } catch {
    return false;
  }
  return false;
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
      if (
        event.key === null ||
        event.key === GUEST_CART_SYNC_LOCK_KEY ||
        event.key === GUEST_CART_SYNC_LOCK_TURN_KEY ||
        event.key.startsWith(GUEST_CART_SYNC_LOCK_REQ_PREFIX)
      ) {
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

/**
 * Lamport's Fast Mutual Exclusion Algorithm over atomic single-key `localStorage` registers
 * (`X` = `GUEST_CART_SYNC_LOCK_TURN_KEY`, `Y` = `GUEST_CART_SYNC_LOCK_KEY`, `b[i]` = `GUEST_CART_SYNC_LOCK_REQ_PREFIX + owner`).
 * Guarantees mutual exclusion across tabs using only atomic read/write (no CAS required), even when
 * two tabs simultaneously read an empty lock state and interleave arbitrarily.
 */
async function acquireLamportStorageLock(owner: string, deadline: number): Promise<LamportAcquireStatus> {
  const myReqKey = reqKey(owner);
  while (Date.now() < deadline) {
    // Step 1: b[owner] := true
    if (!writeLockRecord(myReqKey, owner)) {
      return 'unavailable';
    }
    // Step 2: X := owner
    if (!writeLockRecord(GUEST_CART_SYNC_LOCK_TURN_KEY, owner)) {
      removeKeyQuietly(myReqKey);
      notifyLocalLockReleased();
      return 'unavailable';
    }
    // Step 3: if Y != 0, back off and wait until Y clears
    const yBefore = readValidLockRecord(GUEST_CART_SYNC_LOCK_KEY);
    if (yBefore !== null && yBefore.owner !== owner) {
      removeKeyQuietly(myReqKey);
      notifyLocalLockReleased();
      await waitForStorageLockRelease(SYNC_LOCK_RETRY_MS);
      continue;
    }
    // Step 4: Y := owner
    if (!writeLockRecord(GUEST_CART_SYNC_LOCK_KEY, owner)) {
      removeKeyQuietly(myReqKey);
      notifyLocalLockReleased();
      return 'unavailable';
    }
    // Step 5 (Fast path): if X == owner, no other tab wrote X after us -> exclusive lock acquired.
    const xAfter = readValidLockRecord(GUEST_CART_SYNC_LOCK_TURN_KEY);
    if (xAfter !== null && xAfter.owner === owner) {
      return 'acquired';
    }
    // Step 6 (Slow path — contention detected): clear b[owner] and wait for all other active b[j].
    removeKeyQuietly(myReqKey);
    notifyLocalLockReleased();

    while (Date.now() < deadline && hasOtherActiveRequest(owner)) {
      await waitForStorageLockRelease(SYNC_LOCK_RETRY_MS);
    }
    if (hasOtherActiveRequest(owner)) {
      return 'timeout';
    }

    // Step 7: if we still own Y after all competing b[j] cleared, refresh TTL and enter CS.
    const yAfter = readValidLockRecord(GUEST_CART_SYNC_LOCK_KEY);
    if (yAfter !== null && yAfter.owner === owner) {
      writeLockRecord(GUEST_CART_SYNC_LOCK_KEY, owner);
      return 'acquired';
    }

    // Another contender won Y (or already finished and cleared Y).
    const yWait = readValidLockRecord(GUEST_CART_SYNC_LOCK_KEY);
    if (yWait !== null && yWait.owner !== owner) {
      await waitForStorageLockRelease(SYNC_LOCK_RETRY_MS);
    }
  }
  return 'timeout';
}

function releaseLamportStorageLock(owner: string) {
  try {
    if (hasLocalStorage()) {
      // Clear Y before clearing b[owner] so any slow-path tab waiting on b[owner] observes the final Y state.
      const currentY = readLockRecord(GUEST_CART_SYNC_LOCK_KEY);
      if (currentY && currentY.owner === owner) {
        window.localStorage.removeItem(GUEST_CART_SYNC_LOCK_KEY);
      }
      window.localStorage.removeItem(reqKey(owner));
      const currentX = readLockRecord(GUEST_CART_SYNC_LOCK_TURN_KEY);
      if (currentX && currentX.owner === owner) {
        window.localStorage.removeItem(GUEST_CART_SYNC_LOCK_TURN_KEY);
      }
    }
  } catch {
    // Ignore storage removal errors; lock TTL guarantees eventual recovery.
  } finally {
    notifyLocalLockReleased();
  }
}

async function withInProcessLock<T>(task: () => Promise<T> | T): Promise<T> {
  const prev = inProcessFallbackChain;
  let release!: () => void;
  inProcessFallbackChain = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await task();
  } finally {
    release();
  }
}

/**
 * Serializes all cross-tab guest cart mutations (`addEntry`, `setEntryQuantity`, `removeEntry`,
 * `pruneVariants`, `replaceEntries`, `clear`) and sync transitions (`beginSyncBatch`,
 * `acknowledgeSyncBatch`) under one shared lock.
 *
 * Uses the browser Web Locks API (`navigator.locks`) when available, and falls back to Lamport's
 * Fast Mutual Exclusion Algorithm over `localStorage` registers (with lease TTL recovery) when
 * Web Locks is unavailable (e.g. non-secure HTTP or JSDOM).
 */
export async function withGuestCartLock<T>(task: () => Promise<T> | T): Promise<T> {
  const webLocks = getWebLocks();
  if (webLocks) {
    let taskEntered = false;
    try {
      return await webLocks.request(GUEST_CART_SYNC_LOCK_KEY, async () => {
        taskEntered = true;
        return await task();
      });
    } catch (err) {
      if (taskEntered) {
        throw err;
      }
      // Fall back to Lamport localStorage lock if Web Locks is unavailable in this context (e.g. SecurityError).
    }
  }

  if (!hasLocalStorage()) {
    return withInProcessLock(task);
  }

  const owner = createLockOwner();
  const deadline = Date.now() + SYNC_LOCK_MAX_WAIT_MS;
  const status = await acquireLamportStorageLock(owner, deadline);
  if (status === 'unavailable') {
    return withInProcessLock(task);
  }
  if (status === 'timeout') {
    throw new Error('Không thể đồng bộ giỏ hàng do tab khác đang giữ khóa quá lâu. Vui lòng thử lại.');
  }
  try {
    return await task();
  } finally {
    releaseLamportStorageLock(owner);
  }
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
  addEntry: (variantId: number, quantity: number, availableStock: number) => Promise<GuestMutationResult>;
  setEntryQuantity: (variantId: number, quantity: number, availableStock?: number) => Promise<GuestMutationResult>;
  removeEntry: (variantId: number) => Promise<void>;
  pruneVariants: (variantIds: number[], warnings?: CartWarning[]) => Promise<void>;
  replaceEntries: (entries: GuestCartEntry[]) => Promise<void>;
  syncFromStorage: () => void;
  beginSyncBatch: () => Promise<PendingSyncBatch | null>;
  acknowledgeSyncBatch: (batch: PendingSyncBatch, warnings?: CartWarning[]) => Promise<AcknowledgeSyncResult>;
  markSyncFailed: (error: ParsedCartError) => void;
  setSyncState: (syncing: boolean, syncFailed?: boolean) => void;
  setPersistentWarnings: (warnings: CartWarning[]) => void;
  clearPersistentWarnings: () => void;
  clear: () => Promise<void>;
}

export const createGuestCartStore = () => create<GuestCartState>((set, get) => ({
  entries: readStoredGuestEntries(),
  pendingSyncBatch: readStoredPendingSyncBatch(),
  ackedSyncIds: readStoredAckedSyncIds(),
  syncing: false,
  syncFailed: false,
  syncError: null,
  persistentWarnings: [],

  addEntry: async (variantId, quantity, availableStock) => {
    if (!Number.isInteger(variantId) || variantId <= 0 || !Number.isInteger(quantity) || quantity <= 0) {
      return { ok: false, code: 'VALIDATION_ERROR', message: 'Số lượng phải là số nguyên lớn hơn 0.' };
    }
    if (availableStock <= 0) {
      return { ok: false, code: 'CART_EXCEEDS_STOCK', availableStock: 0, message: 'Sản phẩm hiện đã hết hàng.' };
    }
    return withGuestCartLock(() => {
      const current = hasLocalStorage() ? readStoredGuestEntries() : get().entries;
      const existing = current.find((item) => item.variantId === variantId);
      if (!existing && current.length >= MAX_CART_ITEMS) {
        set({ entries: current });
        return {
          ok: false,
          code: 'CART_LIMIT_EXCEEDED',
          message: `Giỏ hàng chỉ chứa tối đa ${MAX_CART_ITEMS} loại sản phẩm.`,
        };
      }
      const existingQty = existing?.quantity ?? 0;
      const nextQuantity = existingQty + quantity;
      if (nextQuantity > availableStock) {
        set({ entries: current });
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
    });
  },

  setEntryQuantity: async (variantId, quantity, availableStock) => {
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
    return withGuestCartLock(() => {
      const current = hasLocalStorage() ? readStoredGuestEntries() : get().entries;
      if (!current.some((item) => item.variantId === variantId)) {
        set({ entries: current });
        return { ok: false, code: 'CART_ITEM_NOT_FOUND', message: 'Sản phẩm không còn trong giỏ hàng.' };
      }
      const next = current.map((item) => (item.variantId === variantId ? { ...item, quantity } : item));
      writeStoredEntries(next);
      set({ entries: next, syncFailed: false, syncError: null });
      return { ok: true };
    });
  },

  removeEntry: async (variantId) => {
    await withGuestCartLock(() => {
      const current = hasLocalStorage() ? readStoredGuestEntries() : get().entries;
      const next = current.filter((item) => item.variantId !== variantId);
      writeStoredEntries(next);
      if (next.length === 0 && !get().syncing) {
        writeStoredPendingSyncBatch(null);
        set({ entries: next, pendingSyncBatch: null, syncFailed: false, syncError: null });
        return;
      }
      set({ entries: next });
    });
  },

  pruneVariants: async (variantIds, warnings = []) => {
    if (variantIds.length === 0) return;
    await withGuestCartLock(() => {
      const drop = new Set(variantIds);
      const current = hasLocalStorage() ? readStoredGuestEntries() : get().entries;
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
    });
  },

  replaceEntries: async (entries) => {
    await withGuestCartLock(() => {
      const normalized = normalizeEntries(entries);
      writeStoredEntries(normalized);
      writeStoredPendingSyncBatch(null);
      set({ entries: normalized, pendingSyncBatch: null, syncing: false, syncFailed: false, syncError: null });
    });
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
    return withGuestCartLock(() => {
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
    return withGuestCartLock(() => {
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

  clear: async () => {
    await withGuestCartLock(() => {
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
    });
  },
}));

export const useGuestCartStore = createGuestCartStore();

export const guestCartTotalItems = (entries: GuestCartEntry[]) =>
  entries.reduce((sum, item) => sum + item.quantity, 0);
