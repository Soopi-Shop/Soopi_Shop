import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClientContext, keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useAuthContext } from './useAuthContext';
import {
  EMPTY_CART,
  addCartItem,
  fetchCart,
  parseCartError,
  quoteGuestCart,
  removeCartItem,
  syncGuestCart,
  updateCartItem,
} from '../lib/cart';
import type { CartData, CartWarning, ParsedCartError } from '../lib/cart';
import {
  GUEST_CART_ACKED_SYNC_IDS_KEY,
  GUEST_CART_STORAGE_KEY,
  GUEST_CART_SYNC_BATCH_KEY,
  guestCartTotalItems,
  useGuestCartStore,
} from '../stores/guestCartStore';

/** Scoped by currentUserId so signing out / switching accounts never flashes the previous user's cart cache. */
export function cartQueryKey(userId?: number) {
  return ['cart', userId ?? 'anonymous'] as const;
}

export function guestCartQuoteKey(entries: { variantId: number; quantity: number }[]) {
  return ['guest-cart-quote', entries.map((e) => `${e.variantId}:${e.quantity}`).join(',')] as const;
}

/**
 * Runs a single idempotent Guest -> Customer cart sync batch (`POST /api/v1/cart/sync`).
 * Shared across `useGuestCartSync` and manual retry on `/cart`; serialized across tabs via the
 * shared cross-tab sync lock and within a tab via Zustand `syncing`.
 */
async function runGuestCartSync(
  queryClient: QueryClient,
  currentUserId: number | undefined,
  getToken: () => Promise<string | null>,
): Promise<boolean> {
  try {
    const batch = await useGuestCartStore.getState().beginSyncBatch();
    if (!batch) {
      return false;
    }
    const key = cartQueryKey(currentUserId);
    const synced = await syncGuestCart(getToken, batch.entries, batch.syncId);
    await queryClient.cancelQueries({ queryKey: key });
    const ack = await useGuestCartStore.getState().acknowledgeSyncBatch(batch, synced.warnings);
    if (ack.applied || !queryClient.getQueryData<CartData>(key)) {
      queryClient.setQueryData<CartData>(key, synced);
    }
    if (!ack.applied) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
    return true;
  } catch (err) {
    // Keep guest entries and pending batch syncId intact so the user can retry safely without duplicating quantities.
    useGuestCartStore.getState().markSyncFailed(parseCartError(err));
    return false;
  }
}

/**
 * 1) Keeps Guest cart synced across open browser tabs via the `storage` event.
 * 2) Syncs temporary Guest cart items into PostgreSQL once the user signs in as CUSTOMER (API-CART-05),
 *    acknowledging only the submitted batch (preserving concurrent cross-tab edits) and gating `GET /cart`
 *    until pending batches finish or fail.
 */
export function useGuestCartSync() {
  const { isLoaded, isSignedIn, role, currentUserId, getToken } = useAuthContext();
  const entries = useGuestCartStore((s) => s.entries);
  const syncing = useGuestCartStore((s) => s.syncing);
  const syncFailed = useGuestCartStore((s) => s.syncFailed);
  const syncFromStorage = useGuestCartStore((s) => s.syncFromStorage);
  const queryClient = useContext(QueryClientContext);

  // Cross-tab synchronization for Guest cart & pending sync batches.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return undefined;
    }
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === GUEST_CART_STORAGE_KEY ||
        event.key === GUEST_CART_SYNC_BATCH_KEY ||
        event.key === GUEST_CART_ACKED_SYNC_IDS_KEY
      ) {
        syncFromStorage();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [syncFromStorage]);

  useEffect(() => {
    if (!queryClient || !isLoaded || !isSignedIn || role !== 'CUSTOMER' || entries.length === 0 || syncFailed || syncing) {
      return;
    }
    void runGuestCartSync(queryClient, currentUserId, getToken);
  }, [isLoaded, isSignedIn, role, currentUserId, entries, syncFailed, syncing, getToken, queryClient]);
}

/** Customer server cart count — must only be mounted inside a QueryClientProvider. */
export function useCustomerCartCount(): number {
  const { isLoaded, isSignedIn, role, currentUserId, getToken } = useAuthContext();
  const guestEntries = useGuestCartStore((s) => s.entries);
  const syncing = useGuestCartStore((s) => s.syncing);
  const syncFailed = useGuestCartStore((s) => s.syncFailed);
  const isCustomer = isLoaded && isSignedIn && role === 'CUSTOMER';
  const readyForFetch = isCustomer && !syncing && (guestEntries.length === 0 || syncFailed);

  const customerCart = useQuery({
    queryKey: cartQueryKey(currentUserId),
    queryFn: ({ signal }) => fetchCart(getToken, signal),
    enabled: readyForFetch,
    retry: false,
  });

  return isCustomer ? (customerCart.data?.totalItems ?? 0) : 0;
}

/** Safe outside QueryClientProvider (e.g. fallback auth tests without QueryClientProvider). */
export function useHasQueryClient(): boolean {
  return useContext(QueryClientContext) !== undefined;
}

export interface CartActionOutcome {
  ok: boolean;
  error?: ParsedCartError;
}

/** Unified Cart controller for both authenticated Customers (DB) and Guests (localStorage + Backend quote). */
export function useCart() {
  const { isLoaded, isSignedIn, role, currentUserId, profileError, retryProfile, isRetryingProfile, getToken } = useAuthContext();
  const isCustomer = isLoaded && isSignedIn && role === 'CUSTOMER';
  const isNonCustomerRole = isLoaded && isSignedIn && Boolean(role) && role !== 'CUSTOMER';
  const isProfileUnavailable = isLoaded && isSignedIn && !role;
  const isCartBlockedForSignedIn = isNonCustomerRole || isProfileUnavailable;

  const guestEntries = useGuestCartStore((s) => s.entries);
  const syncing = useGuestCartStore((s) => s.syncing);
  const syncFailed = useGuestCartStore((s) => s.syncFailed);
  const syncError = useGuestCartStore((s) => s.syncError);
  const persistentWarnings = useGuestCartStore((s) => s.persistentWarnings);
  const addGuestEntry = useGuestCartStore((s) => s.addEntry);
  const setGuestQuantity = useGuestCartStore((s) => s.setEntryQuantity);
  const removeGuestEntry = useGuestCartStore((s) => s.removeEntry);
  const pruneGuestVariants = useGuestCartStore((s) => s.pruneVariants);
  const clearPersistentWarnings = useGuestCartStore((s) => s.clearPersistentWarnings);

  useGuestCartSync();

  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<ParsedCartError | null>(null);
  const [dismissedWarnings, setDismissedWarnings] = useState(false);
  const inFlightRef = useRef(false);

  const retrySync = useCallback(async (): Promise<boolean> => {
    if (!isCustomer) return false;
    return runGuestCartSync(queryClient, currentUserId, getToken);
  }, [isCustomer, queryClient, currentUserId, getToken]);

  const pendingGuestCount = guestCartTotalItems(guestEntries);

  const customerKey = cartQueryKey(currentUserId);
  const readyForCustomerFetch = isCustomer && !syncing && (guestEntries.length === 0 || syncFailed);

  const customerQuery = useQuery({
    queryKey: customerKey,
    queryFn: ({ signal }) => fetchCart(getToken, signal),
    enabled: readyForCustomerFetch,
    retry: false,
  });

  const guestQuoteKey = guestCartQuoteKey(guestEntries);
  const guestQuery = useQuery({
    queryKey: guestQuoteKey,
    queryFn: ({ signal }) => quoteGuestCart(guestEntries, signal),
    enabled: isLoaded && !isSignedIn && guestEntries.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
  });

  // Automatically remove dead/hidden variantIds from Guest localStorage while preserving the user-facing warning.
  useEffect(() => {
    if (!isLoaded || isSignedIn || !guestQuery.data || guestQuery.isPlaceholderData || guestEntries.length === 0) {
      return;
    }
    const liveIds = new Set(guestQuery.data.items.map((item) => item.variantId));
    const deadIds = guestEntries.filter((entry) => !liveIds.has(entry.variantId)).map((entry) => entry.variantId);
    if (deadIds.length > 0) {
      const deadSet = new Set(deadIds);
      const removalWarnings = guestQuery.data.warnings.filter((w) => deadSet.has(w.variantId));
      void pruneGuestVariants(deadIds, removalWarnings.length > 0 ? removalWarnings : [{
        variantId: deadIds[0],
        code: 'CART_ITEM_INACTIVE',
        message: 'Một số sản phẩm trong giỏ tạm đã ngừng kinh doanh hoặc không còn tồn tại và đã được gỡ khỏi giỏ.',
        availableStock: 0,
      }]).catch(() => {});
    }
  }, [isLoaded, isSignedIn, guestQuery.data, guestQuery.isPlaceholderData, guestEntries, pruneGuestVariants]);

  const addMutation = useMutation({
    mutationFn: ({ variantId, quantity }: { variantId: number; quantity: number }) =>
      addCartItem(getToken, variantId, quantity),
    onSuccess: (data) => {
      setActionError(null);
      setDismissedWarnings(false);
      queryClient.setQueryData<CartData>(customerKey, data);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ cartItemId, quantity }: { cartItemId: number; quantity: number }) =>
      updateCartItem(getToken, cartItemId, quantity),
    onSuccess: (data) => {
      setActionError(null);
      setDismissedWarnings(false);
      queryClient.setQueryData<CartData>(customerKey, data);
    },
  });

  const removeMutation = useMutation({
    mutationFn: (cartItemId: number) => removeCartItem(getToken, cartItemId),
    onSuccess: (data) => {
      setActionError(null);
      setDismissedWarnings(false);
      queryClient.setQueryData<CartData>(customerKey, data);
    },
  });

  const cart: CartData = isCustomer
    ? (customerQuery.data ?? EMPTY_CART)
    : !isSignedIn && guestEntries.length > 0
      ? (guestQuery.data ?? EMPTY_CART)
      : EMPTY_CART;

  const isLoading = !isLoaded || (isCustomer
    ? (syncing || (!syncFailed && guestEntries.length > 0) || customerQuery.isPending)
    : (!isSignedIn && guestEntries.length > 0 && guestQuery.isPending && !guestQuery.data));

  const loadError = isCustomer
    ? (customerQuery.isError ? parseCartError(customerQuery.error) : null)
    : (!isSignedIn && guestQuery.isError ? parseCartError(guestQuery.error) : null);

  const isMutating = addMutation.isPending || updateMutation.isPending || removeMutation.isPending;

  async function addItem(variantId: number, quantity: number, knownStock?: number): Promise<CartActionOutcome> {
    if (inFlightRef.current) {
      return { ok: false };
    }
    setActionError(null);
    if (isNonCustomerRole) {
      const error: ParsedCartError = {
        code: 'AUTH_FORBIDDEN',
        message: 'Chỉ tài khoản khách hàng (Customer) mới có thể thêm sản phẩm vào giỏ hàng.',
        availableStock: null,
      };
      setActionError(error);
      return { ok: false, error };
    }
    if (isProfileUnavailable) {
      const error: ParsedCartError = {
        code: 'AUTH_ACCOUNT_LOCKED',
        message: profileError ?? 'Không thể xác minh tài khoản của bạn. Vui lòng thử lại.',
        availableStock: null,
      };
      setActionError(error);
      return { ok: false, error };
    }
    if (isCustomer) {
      inFlightRef.current = true;
      try {
        await addMutation.mutateAsync({ variantId, quantity });
        return { ok: true };
      } catch (err) {
        const parsed = parseCartError(err);
        setActionError(parsed);
        if (parsed.code === 'CART_EXCEEDS_STOCK' || parsed.code === 'CART_ITEM_INACTIVE') {
          void queryClient.invalidateQueries({ queryKey: customerKey });
        }
        return { ok: false, error: parsed };
      } finally {
        inFlightRef.current = false;
      }
    }
    inFlightRef.current = true;
    try {
      const stock = knownStock ?? cart.items.find((item) => item.variantId === variantId)?.availableStock ?? 0;
      const result = await addGuestEntry(variantId, quantity, stock);
      if (!result.ok) {
        const error: ParsedCartError = {
          code: result.code ?? 'VALIDATION_ERROR',
          message: result.message ?? 'Không thể thêm sản phẩm vào giỏ hàng.',
          availableStock: result.availableStock ?? null,
          currentInCart: result.currentInCart ?? null,
        };
        setActionError(error);
        return { ok: false, error };
      }
      setDismissedWarnings(false);
      return { ok: true };
    } catch (err) {
      const parsed = parseCartError(err);
      setActionError(parsed);
      return { ok: false, error: parsed };
    } finally {
      inFlightRef.current = false;
    }
  }

  async function changeQuantity(cartItemId: number, variantId: number, quantity: number, knownStock?: number): Promise<CartActionOutcome> {
    if (inFlightRef.current) {
      return { ok: false };
    }
    setActionError(null);
    if (isCartBlockedForSignedIn) {
      const error: ParsedCartError = {
        code: isNonCustomerRole ? 'AUTH_FORBIDDEN' : 'AUTH_ACCOUNT_LOCKED',
        message: profileError ?? 'Tài khoản hiện tại không thể thao tác giỏ hàng.',
        availableStock: null,
      };
      setActionError(error);
      return { ok: false, error };
    }
    if (isCustomer) {
      inFlightRef.current = true;
      try {
        await updateMutation.mutateAsync({ cartItemId, quantity });
        return { ok: true };
      } catch (err) {
        const parsed = parseCartError(err);
        setActionError(parsed);
        if (parsed.code === 'CART_EXCEEDS_STOCK' || parsed.code === 'CART_ITEM_INACTIVE' || parsed.code === 'CART_ITEM_NOT_FOUND') {
          void queryClient.invalidateQueries({ queryKey: customerKey });
        }
        return { ok: false, error: parsed };
      } finally {
        inFlightRef.current = false;
      }
    }
    inFlightRef.current = true;
    try {
      const result = await setGuestQuantity(variantId, quantity, knownStock);
      if (!result.ok) {
        const error: ParsedCartError = {
          code: result.code ?? 'VALIDATION_ERROR',
          message: result.message ?? 'Không thể cập nhật số lượng.',
          availableStock: result.availableStock ?? null,
        };
        setActionError(error);
        return { ok: false, error };
      }
      setDismissedWarnings(false);
      return { ok: true };
    } catch (err) {
      const parsed = parseCartError(err);
      setActionError(parsed);
      return { ok: false, error: parsed };
    } finally {
      inFlightRef.current = false;
    }
  }

  async function removeItem(cartItemId: number, variantId: number): Promise<CartActionOutcome> {
    if (inFlightRef.current) {
      return { ok: false };
    }
    setActionError(null);
    if (isCartBlockedForSignedIn) {
      return { ok: false };
    }
    if (isCustomer) {
      inFlightRef.current = true;
      try {
        await removeMutation.mutateAsync(cartItemId);
        return { ok: true };
      } catch (err) {
        const parsed = parseCartError(err);
        setActionError(parsed);
        void queryClient.invalidateQueries({ queryKey: customerKey });
        return { ok: false, error: parsed };
      } finally {
        inFlightRef.current = false;
      }
    }
    inFlightRef.current = true;
    try {
      await removeGuestEntry(variantId);
      return { ok: true };
    } catch (err) {
      const parsed = parseCartError(err);
      setActionError(parsed);
      return { ok: false, error: parsed };
    } finally {
      inFlightRef.current = false;
    }
  }

  const warnings = useMemo<CartWarning[]>(() => {
    if (dismissedWarnings) return [];
    const seen = new Set<string>();
    const combined: CartWarning[] = [];
    for (const warning of [...persistentWarnings, ...cart.warnings]) {
      const key = `${warning.variantId}:${warning.code}:${warning.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(warning);
      }
    }
    return combined;
  }, [dismissedWarnings, persistentWarnings, cart.warnings]);

  return {
    cart,
    warnings,
    isCustomer,
    isGuest: isLoaded && !isSignedIn,
    isNonCustomerSignedIn: isNonCustomerRole,
    isProfileUnavailable,
    isCartBlockedForSignedIn,
    profileError,
    retryProfile,
    isRetryingProfile,
    isLoading,
    isFetching: isCustomer ? (syncing || customerQuery.isFetching) : guestQuery.isFetching,
    isMutating,
    syncing,
    syncFailed,
    syncError,
    pendingGuestCount,
    retrySync,
    loadError,
    actionError,
    clearActionError: () => setActionError(null),
    dismissWarnings: () => {
      clearPersistentWarnings();
      setDismissedWarnings(true);
    },
    refetch: () => {
      if (isCustomer) void customerQuery.refetch();
      else if (!isSignedIn && guestEntries.length > 0) void guestQuery.refetch();
    },
    addItem,
    changeQuantity,
    removeItem,
  };
}
