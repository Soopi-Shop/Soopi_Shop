import { useSyncExternalStore } from 'react';
import { formatCategoryName } from './catalogMedia';

export const MIN_COMPARE_ITEMS = 2;
export const MAX_COMPARE_ITEMS = 4;
const STORAGE_KEY = 'soopi_compare_items';
const WEB_LOCK_NAME = 'soopi_compare';
const LOCK_KEY = 'soopi_compare_lock';
const LOCK_TURN_KEY = 'soopi_compare_lock_turn';
const LOCK_REQ_PREFIX = 'soopi_compare_lock_req.';
const LOCK_TTL_MS = 3_000;
const LOCK_RETRY_MS = 10;
const LOCK_MAX_WAIT_MS = 5_000;

interface WebLockManagerLike {
  request<T>(name: string, callback: () => Promise<T> | T): Promise<T>;
}

interface LockRecord {
  owner: string;
  expiresAt: number;
}

let lockOwnerSeq = 0;
let fallbackChain: Promise<void> = Promise.resolve();

function createLockOwner(): string {
  lockOwnerSeq += 1;
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${lockOwnerSeq}`;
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

function readValidLockRecord(storage: Storage, key: string): LockRecord | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { owner?: unknown; expiresAt?: unknown };
    if (
      !parsed
      || typeof parsed.owner !== 'string'
      || !parsed.owner
      || typeof parsed.expiresAt !== 'number'
      || !Number.isFinite(parsed.expiresAt)
      || parsed.expiresAt <= Date.now()
    ) {
      return null;
    }
    return { owner: parsed.owner, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

function writeLockRecord(storage: Storage, key: string, owner: string): boolean {
  try {
    storage.setItem(key, JSON.stringify({ owner, expiresAt: Date.now() + LOCK_TTL_MS }));
    return true;
  } catch {
    return false;
  }
}

function removeKeyQuietly(storage: Storage, key: string) {
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage removal errors; TTL guarantees eventual recovery.
  }
}

function hasOtherActiveRequest(storage: Storage, selfOwner: string): boolean {
  const selfKey = `${LOCK_REQ_PREFIX}${selfOwner}`;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith(LOCK_REQ_PREFIX) && key !== selfKey) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      if (readValidLockRecord(storage, key)) {
        return true;
      }
      removeKeyQuietly(storage, key);
    }
  } catch {
    return false;
  }
  return false;
}

function waitForLockRelease(delayMs: number): Promise<void> {
  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('storage', onStorage);
      }
      resolve();
    };
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null
        || event.key === LOCK_KEY
        || event.key === LOCK_TURN_KEY
        || event.key.startsWith(LOCK_REQ_PREFIX)
      ) {
        finish();
      }
    };
    const timer = setTimeout(finish, delayMs);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', onStorage);
    }
  });
}

async function acquireLamportLock(storage: Storage, owner: string, deadline: number): Promise<boolean> {
  const myReqKey = `${LOCK_REQ_PREFIX}${owner}`;
  while (Date.now() < deadline) {
    if (!writeLockRecord(storage, myReqKey, owner)) return false;
    if (!writeLockRecord(storage, LOCK_TURN_KEY, owner)) {
      removeKeyQuietly(storage, myReqKey);
      return false;
    }
    const yBefore = readValidLockRecord(storage, LOCK_KEY);
    if (yBefore !== null && yBefore.owner !== owner) {
      removeKeyQuietly(storage, myReqKey);
      await waitForLockRelease(LOCK_RETRY_MS);
      continue;
    }
    if (!writeLockRecord(storage, LOCK_KEY, owner)) {
      removeKeyQuietly(storage, myReqKey);
      return false;
    }
    const xAfter = readValidLockRecord(storage, LOCK_TURN_KEY);
    if (xAfter !== null && xAfter.owner === owner) {
      return true;
    }
    removeKeyQuietly(storage, myReqKey);
    while (Date.now() < deadline && hasOtherActiveRequest(storage, owner)) {
      await waitForLockRelease(LOCK_RETRY_MS);
    }
    if (hasOtherActiveRequest(storage, owner)) {
      return false;
    }
    const yAfter = readValidLockRecord(storage, LOCK_KEY);
    if (yAfter !== null && yAfter.owner === owner) {
      writeLockRecord(storage, LOCK_KEY, owner);
      return true;
    }
    const yWait = readValidLockRecord(storage, LOCK_KEY);
    if (yWait !== null && yWait.owner !== owner) {
      await waitForLockRelease(LOCK_RETRY_MS);
    }
  }
  return false;
}

function releaseLamportLock(storage: Storage, owner: string) {
  const currentY = readValidLockRecord(storage, LOCK_KEY);
  if (currentY && currentY.owner === owner) {
    removeKeyQuietly(storage, LOCK_KEY);
  }
  removeKeyQuietly(storage, `${LOCK_REQ_PREFIX}${owner}`);
  const currentX = readValidLockRecord(storage, LOCK_TURN_KEY);
  if (currentX && currentX.owner === owner) {
    removeKeyQuietly(storage, LOCK_TURN_KEY);
  }
}

async function withCompareLock<T>(operation: () => T): Promise<T> {
  const webLocks = getWebLocks();
  if (webLocks) {
    return webLocks.request(WEB_LOCK_NAME, () => operation());
  }
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return operation();
  }
  const run = async () => {
    const storage = window.localStorage;
    const owner = createLockOwner();
    const acquired = await acquireLamportLock(storage, owner, Date.now() + LOCK_MAX_WAIT_MS);
    if (!acquired) {
      throw new Error('Không thể đồng bộ danh sách so sánh giữa các tab. Vui lòng thử lại.');
    }
    try {
      return operation();
    } finally {
      releaseLamportLock(storage, owner);
    }
  };
  const next = fallbackChain.then(run, run);
  fallbackChain = next.then(() => undefined, () => undefined);
  return next;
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
  accessoryType?: string | null;
}

function normalizeAccessoryType(value?: string | null): string {
  return value ? value.trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

function isAccessoryCategory(categoryName?: string | null): boolean {
  if (!categoryName) return false;
  const normalized = formatCategoryName(categoryName)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
  return normalized === 'phu kien';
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

function toLockErrorMessage(err: unknown): string {
  return err instanceof Error && err.message
    ? err.message
    : 'Không thể đồng bộ danh sách so sánh giữa các tab. Vui lòng thử lại.';
}

export async function toggleCompareItem(item: CompareItem): Promise<{ ok: boolean; error?: string }> {
  try {
    return await withCompareLock(() => {
      const currentItems = readStorage();
      const existing = currentItems.some(i => i.id === item.id);
      if (existing) {
        emit({ items: currentItems.filter(i => i.id !== item.id), error: null });
        return { ok: true };
      }
      if (currentItems.length > 0 && currentItems[0].categoryId !== item.categoryId) {
        const error = `Chỉ có thể so sánh các sản phẩm cùng danh mục (đang chọn: ${formatCategoryName(currentItems[0].categoryName)}, vừa chọn: ${formatCategoryName(item.categoryName)}).`;
        emit({ items: currentItems, error }, false);
        return { ok: false, error };
      }
      if (currentItems.length > 0) {
        const firstType = normalizeAccessoryType(currentItems[0].accessoryType);
        const nextType = normalizeAccessoryType(item.accessoryType);
        const checkAccessory =
          isAccessoryCategory(currentItems[0].categoryName)
          || isAccessoryCategory(item.categoryName)
          || Boolean(firstType)
          || Boolean(nextType);
        if (checkAccessory && ((firstType && nextType && firstType !== nextType) || Boolean(firstType) !== Boolean(nextType))) {
          const error = `Chỉ có thể so sánh các phụ kiện cùng loại (đang chọn: ${currentItems[0].accessoryType?.trim() || 'Chưa phân loại'}, vừa chọn: ${item.accessoryType?.trim() || 'Chưa phân loại'}).`;
          emit({ items: currentItems, error }, false);
          return { ok: false, error };
        }
      }
      if (currentItems.length >= MAX_COMPARE_ITEMS) {
        const error = `Chỉ có thể so sánh tối đa ${MAX_COMPARE_ITEMS} sản phẩm cùng lúc.`;
        emit({ items: currentItems, error }, false);
        return { ok: false, error };
      }
      emit({ items: [...currentItems, item], error: null });
      return { ok: true };
    });
  } catch (err) {
    const error = toLockErrorMessage(err);
    emit({ items: state.items, error }, false);
    return { ok: false, error };
  }
}

export async function removeCompareItem(productId: number): Promise<void> {
  try {
    await withCompareLock(() => {
      const currentItems = readStorage();
      emit({ items: currentItems.filter(i => i.id !== productId), error: null });
    });
  } catch (err) {
    emit({ items: state.items, error: toLockErrorMessage(err) }, false);
  }
}

export async function clearCompareItems(): Promise<void> {
  try {
    await withCompareLock(() => {
      emit({ items: [], error: null });
    });
  } catch (err) {
    emit({ items: state.items, error: toLockErrorMessage(err) }, false);
  }
}

export async function replaceCompareItems(items: CompareItem[]): Promise<void> {
  try {
    await withCompareLock(() => {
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
  } catch (err) {
    emit({ items: state.items, error: toLockErrorMessage(err) }, false);
  }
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
