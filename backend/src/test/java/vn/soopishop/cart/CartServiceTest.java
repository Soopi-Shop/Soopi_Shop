package vn.soopishop.cart;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import vn.soopishop.cart.CartDtos.AddCartItemRequest;
import vn.soopishop.cart.CartDtos.CartResponse;
import vn.soopishop.cart.CartDtos.CartWarning;
import vn.soopishop.cart.CartRepository.CartItemRow;
import vn.soopishop.cart.CartRepository.VariantSnapshot;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class CartServiceTest {

    CartRepository repo;
    UserAccountService accounts;
    CartService service;
    User customer;

    @BeforeEach
    void setup() {
        repo = mock(CartRepository.class);
        accounts = mock(UserAccountService.class);
        service = new CartService(repo, accounts);

        customer = new User();
        customer.setId(42L);
        customer.setClerkUserId("user_cust");
        customer.setRole(User.Role.CUSTOMER);
        customer.setStatus(User.Status.ACTIVE);
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
    }

    private static VariantSnapshot variant(long id, int stock, boolean active, String productStatus,
                                           String listPrice, String salePrice) {
        return new VariantSnapshot(id, 10L, "AMD Ryzen 7 7800X3D", "amd-ryzen-7-7800x3d", productStatus,
                true, true, "Box", "AMD-7800X3D",
                new BigDecimal(listPrice), new BigDecimal(salePrice), stock, active, "https://img/cpu.png");
    }

    @Test
    void nonCustomerIsForbidden() {
        User staff = new User();
        staff.setId(99L);
        staff.setRole(User.Role.STAFF);
        staff.setStatus(User.Status.ACTIVE);
        when(accounts.loadOrProvision("user_staff")).thenReturn(staff);

        BusinessException ex = assertThrows(BusinessException.class, () -> service.getCart("user_staff"));
        assertEquals(ErrorCode.AUTH_FORBIDDEN, ex.code());
        verifyNoInteractions(repo);
    }

    @Test
    void getCartReturnsEmptyCartWhenUserHasNoCartYet() {
        when(repo.findCartIdByUserId(42L)).thenReturn(Optional.empty());

        CartResponse response = service.getCart("user_cust");
        assertNull(response.cartId());
        assertTrue(response.items().isEmpty());
        assertEquals(0, response.totalItems());
        assertEquals(0, BigDecimal.ZERO.compareTo(response.subtotalAmount()));
        assertFalse(response.hasUnavailableItems());
    }

    @Test
    void addItemRejectsWhenCumulativeQuantityExceedsStockAndReturnsAvailableStock() {
        when(repo.getOrCreateAndLockCart(42L)).thenReturn(7L);
        when(repo.findAndLockVariantSnapshot(100L)).thenReturn(Optional.of(variant(100L, 5, true, "ACTIVE", "10990000", "9890000")));
        when(repo.findQuantityInCart(7L, 100L)).thenReturn(Optional.of(3));

        BusinessException ex = assertThrows(BusinessException.class, () -> service.addItem("user_cust", 100L, 3));
        assertEquals(ErrorCode.CART_EXCEEDS_STOCK, ex.code());
        assertEquals(5, ex.metadata().get("availableStock"));
        assertEquals(3, ex.metadata().get("currentInCart"));
        assertTrue(ex.getMessage().contains("5"));
        var order = inOrder(repo);
        order.verify(repo).getOrCreateAndLockCart(42L);
        order.verify(repo).findAndLockVariantSnapshot(100L);
        verify(repo, never()).upsertItem(anyLong(), anyLong(), anyInt());
    }

    @Test
    void addItemRejectsOutOfStockVariantWithZeroAvailableStock() {
        when(repo.getOrCreateAndLockCart(42L)).thenReturn(7L);
        when(repo.findAndLockVariantSnapshot(100L)).thenReturn(Optional.of(variant(100L, 0, true, "OUT_OF_STOCK", "8000000", "7500000")));
        when(repo.findQuantityInCart(7L, 100L)).thenReturn(Optional.empty());

        BusinessException ex = assertThrows(BusinessException.class, () -> service.addItem("user_cust", 100L, 1));
        assertEquals(ErrorCode.CART_EXCEEDS_STOCK, ex.code());
        assertEquals(0, ex.metadata().get("availableStock"));
    }

    @Test
    void addItemRejectsInactiveVariantOrProductAfterLockingCart() {
        when(repo.getOrCreateAndLockCart(42L)).thenReturn(7L);
        when(repo.findAndLockVariantSnapshot(100L)).thenReturn(Optional.of(variant(100L, 10, false, "ACTIVE", "1000", "900")));

        BusinessException ex = assertThrows(BusinessException.class, () -> service.addItem("user_cust", 100L, 1));
        assertEquals(ErrorCode.CART_ITEM_INACTIVE, ex.code());

        when(repo.findAndLockVariantSnapshot(101L)).thenReturn(Optional.of(variant(101L, 10, true, "INACTIVE", "1000", "900")));
        BusinessException ex2 = assertThrows(BusinessException.class, () -> service.addItem("user_cust", 101L, 1));
        assertEquals(ErrorCode.CART_ITEM_INACTIVE, ex2.code());
        verify(repo, never()).upsertItem(anyLong(), anyLong(), anyInt());
    }

    @Test
    void addItemRejectsWhenCartReachesMaxDistinctItems() {
        when(repo.getOrCreateAndLockCart(42L)).thenReturn(7L);
        when(repo.findAndLockVariantSnapshot(100L)).thenReturn(Optional.of(variant(100L, 10, true, "ACTIVE", "1000", "900")));
        when(repo.findQuantityInCart(7L, 100L)).thenReturn(Optional.empty());
        when(repo.countItemsInCart(7L)).thenReturn(CartService.MAX_CART_ITEMS);

        BusinessException ex = assertThrows(BusinessException.class, () -> service.addItem("user_cust", 100L, 1));
        assertEquals(ErrorCode.CART_LIMIT_EXCEEDED, ex.code());
        assertEquals(CartService.MAX_CART_ITEMS, ex.metadata().get("maxItems"));
        verify(repo, never()).upsertItem(anyLong(), anyLong(), anyInt());
    }

    @Test
    void computesOriginalSubtotalDiscountAndSubtotalOnBackend() {
        VariantSnapshot v1 = variant(100L, 5, true, "ACTIVE", "10990000", "9890000");
        VariantSnapshot v2 = new VariantSnapshot(101L, 11L, "Kingston Fury 32GB", "kingston-fury-32gb", "ACTIVE",
                true, true, "32GB DDR5", "KF-32GB",
                new BigDecimal("2800000"), new BigDecimal("2500000"), 10, true, null);
        when(repo.findCartIdByUserId(42L)).thenReturn(Optional.of(7L));
        when(repo.findItemsByCartId(7L)).thenReturn(List.of(
                new CartItemRow(1L, 7L, 2, v1),
                new CartItemRow(2L, 7L, 1, v2)));

        CartResponse response = service.getCart("user_cust");
        assertEquals(7L, response.cartId());
        assertEquals(3, response.totalItems());
        assertEquals(0, new BigDecimal("24780000.00").compareTo(response.originalSubtotal()));
        assertEquals(0, new BigDecimal("2500000.00").compareTo(response.productDiscount()));
        assertEquals(0, new BigDecimal("22280000.00").compareTo(response.subtotalAmount()));
        assertFalse(response.hasUnavailableItems());
        assertTrue(response.warnings().isEmpty());
    }

    @Test
    void syncClampsExcessQuantityToStockAndDoesNotLeakHiddenVariantName() {
        VariantSnapshot v1 = variant(100L, 4, true, "ACTIVE", "10990000", "9890000");
        VariantSnapshot hiddenDraft = new VariantSnapshot(101L, 99L, "Secret Unreleased RTX 6090", "secret-rtx-6090",
                "INACTIVE", true, true, "Draft", "SECRET-SKU",
                new BigDecimal("50000000"), new BigDecimal("49000000"), 12, false, null);

        when(repo.getOrCreateAndLockCart(42L)).thenReturn(7L);
        when(repo.recordSyncBatch(7L, "sync-batch-1")).thenReturn(true);
        when(repo.findQuantitiesByCartId(7L)).thenReturn(Map.of(100L, 2));
        when(repo.findAndLockVariantSnapshotsByIds(anyCollection())).thenReturn(Map.of(100L, v1, 101L, hiddenDraft));
        when(repo.findItemsByCartId(7L)).thenReturn(List.of(new CartItemRow(1L, 7L, 4, v1)));

        CartResponse response = service.syncGuestCart("user_cust", "sync-batch-1", List.of(
                new AddCartItemRequest(100L, 5),
                new AddCartItemRequest(101L, 1),
                new AddCartItemRequest(999L, 1)));

        verify(repo).recordSyncBatch(7L, "sync-batch-1");
        verify(repo).saveSyncBatchWarnings(eq(7L), eq("sync-batch-1"), argThat(list -> list.size() == 3));
        verify(repo).upsertItem(7L, 100L, 4);
        verify(repo, never()).upsertItem(eq(7L), eq(101L), anyInt());
        assertFalse(response.hasUnavailableItems());
        assertEquals(3, response.warnings().size());
        assertEquals("CART_EXCEEDS_STOCK", response.warnings().get(0).code());
        assertEquals(4, response.warnings().get(0).availableStock());
        assertEquals("CART_ITEM_INACTIVE", response.warnings().get(1).code());
        assertEquals("CART_ITEM_INACTIVE", response.warnings().get(2).code());
        assertEquals(response.warnings().get(1).message(), response.warnings().get(2).message());
        assertFalse(response.warnings().get(1).message().contains("Secret Unreleased"));
    }

    @Test
    void syncRequiresSyncIdForNonEmptyBatchAndReplaysSavedWarningsForDuplicateSyncId() {
        BusinessException missing = assertThrows(BusinessException.class, () ->
                service.syncGuestCart("user_cust", null, List.of(new AddCartItemRequest(100L, 2))));
        assertEquals(ErrorCode.VALIDATION_ERROR, missing.code());
        assertEquals("syncId", missing.metadata().get("field"));
        verifyNoInteractions(repo);

        VariantSnapshot v1 = variant(100L, 3, true, "ACTIVE", "10990000", "9890000");
        List<CartWarning> savedWarnings = List.of(
                new CartWarning(100L, "CART_EXCEEDS_STOCK", "AMD Ryzen 7 7800X3D (Box) chỉ còn 3 sản phẩm trong kho, đã điều chỉnh số lượng", 3),
                new CartWarning(101L, "CART_ITEM_INACTIVE", "Một sản phẩm trong giỏ tạm đã ngừng kinh doanh hoặc không còn tồn tại nên không thể đồng bộ", 0));
        when(repo.getOrCreateAndLockCart(42L)).thenReturn(7L);
        when(repo.recordSyncBatch(7L, "sync-batch-dup")).thenReturn(false);
        when(repo.findSyncBatchWarnings(7L, "sync-batch-dup")).thenReturn(savedWarnings);
        when(repo.findItemsByCartId(7L)).thenReturn(List.of(new CartItemRow(1L, 7L, 3, v1)));

        CartResponse replayed = service.syncGuestCart("user_cust", "sync-batch-dup",
                List.of(new AddCartItemRequest(100L, 5), new AddCartItemRequest(101L, 1)));
        assertEquals(3, replayed.totalItems());
        assertEquals(savedWarnings, replayed.warnings());
        verify(repo, never()).findAndLockVariantSnapshotsByIds(anyCollection());
        verify(repo, never()).upsertItem(anyLong(), anyLong(), anyInt());
    }

    @Test
    void quoteGuestCartFlagsStockShortfallAndNeverLeaksHiddenOrDraftProducts() {
        VariantSnapshot v1 = variant(100L, 2, true, "ACTIVE", "2000000", "1500000");
        VariantSnapshot hiddenDraft = new VariantSnapshot(200L, 99L, "Secret Unreleased GPU", "secret-gpu",
                "INACTIVE", true, true, "Founder", "SECRET-200",
                new BigDecimal("99000000"), new BigDecimal("88000000"), 7, true, "https://img/secret.png");
        when(repo.findVariantSnapshotsByIds(anyCollection())).thenReturn(Map.of(100L, v1, 200L, hiddenDraft));

        CartResponse response = service.quoteGuestCart(List.of(
                new AddCartItemRequest(100L, 4),
                new AddCartItemRequest(200L, 1),
                new AddCartItemRequest(999L, 1)));
        assertNull(response.cartId());
        assertEquals(1, response.items().size());
        assertEquals(100L, response.items().get(0).variantId());
        assertFalse(response.items().get(0).available());
        assertEquals(2, response.items().get(0).availableStock());
        assertTrue(response.hasUnavailableItems());
        assertEquals(0, new BigDecimal("6000000.00").compareTo(response.subtotalAmount()));
        // Hidden draft and nonexistent variant produce identical generic warnings (no existence oracle or data leak).
        assertEquals("CART_ITEM_INACTIVE", response.warnings().get(0).code());
        assertEquals("CART_ITEM_INACTIVE", response.warnings().get(1).code());
        assertEquals(response.warnings().get(0).message(), response.warnings().get(1).message());
        assertFalse(response.warnings().get(0).message().contains("Secret"));
        verifyNoInteractions(accounts);
    }

    @Test
    void getCartMasksAvailableStockForDiscontinuedSavedItems() {
        VariantSnapshot discontinued = variant(100L, 15, false, "INACTIVE", "2000000", "1500000");
        when(repo.findCartIdByUserId(42L)).thenReturn(Optional.of(7L));
        when(repo.findItemsByCartId(7L)).thenReturn(List.of(new CartItemRow(1L, 7L, 1, discontinued)));

        CartResponse response = service.getCart("user_cust");
        assertTrue(response.hasUnavailableItems());
        assertFalse(response.items().get(0).available());
        assertEquals(0, response.items().get(0).availableStock());
    }

    @Test
    void lockedCustomerIsBlockedFromCartOperations() {
        customer.setStatus(User.Status.LOCKED);
        BusinessException ex = assertThrows(BusinessException.class, () -> service.getCart("user_cust"));
        assertEquals(ErrorCode.AUTH_ACCOUNT_LOCKED, ex.code());
        verifyNoInteractions(repo);
    }

    @Test
    void addAndUpdateEnforceQuantityAndStockBoundaries() {
        BusinessException zeroQty = assertThrows(BusinessException.class, () -> service.addItem("user_cust", 100L, 0));
        assertEquals(ErrorCode.VALIDATION_ERROR, zeroQty.code());
        BusinessException negQty = assertThrows(BusinessException.class, () -> service.addItem("user_cust", 100L, -1));
        assertEquals(ErrorCode.VALIDATION_ERROR, negQty.code());
        BusinessException updateZero = assertThrows(BusinessException.class, () -> service.updateItem("user_cust", 1L, 0));
        assertEquals(ErrorCode.VALIDATION_ERROR, updateZero.code());

        VariantSnapshot v = variant(100L, 5, true, "ACTIVE", "1000000", "900000");
        when(repo.getOrCreateAndLockCart(42L)).thenReturn(7L);
        when(repo.findAndLockVariantSnapshot(100L)).thenReturn(Optional.of(v));
        when(repo.findQuantityInCart(7L, 100L)).thenReturn(Optional.of(2));
        when(repo.countItemsInCart(7L)).thenReturn(CartService.MAX_CART_ITEMS);
        when(repo.findItemsByCartId(7L)).thenReturn(List.of(new CartItemRow(1L, 7L, 5, v)));

        // Existing line at MAX_CART_ITEMS and exact stock boundary (2 + 3 == 5) must succeed.
        CartResponse added = service.addItem("user_cust", 100L, 3);
        assertEquals(5, added.totalItems());
        verify(repo).upsertItem(7L, 100L, 5);

        when(repo.findAndLockCartIdByUserId(42L)).thenReturn(Optional.of(7L));
        when(repo.findItemForUserLockingVariant(1L, 42L)).thenReturn(Optional.of(new CartItemRow(1L, 7L, 2, v)));
        CartResponse updatedExact = service.updateItem("user_cust", 1L, 5);
        assertEquals(5, updatedExact.totalItems());
        verify(repo).updateItemQuantity(1L, 7L, 5);

        BusinessException overByOne = assertThrows(BusinessException.class, () -> service.updateItem("user_cust", 1L, 6));
        assertEquals(ErrorCode.CART_EXCEEDS_STOCK, overByOne.code());
        assertEquals(5, overByOne.metadata().get("availableStock"));
    }

    @Test
    void pricingNeverProducesNegativeDiscountWhenSaleExceedsListPrice() {
        VariantSnapshot v = variant(100L, 5, true, "ACTIVE", "1000000", "1200000");
        when(repo.findCartIdByUserId(42L)).thenReturn(Optional.of(7L));
        when(repo.findItemsByCartId(7L)).thenReturn(List.of(new CartItemRow(1L, 7L, 2, v)));

        CartResponse response = service.getCart("user_cust");
        assertEquals(0, BigDecimal.ZERO.compareTo(response.items().get(0).lineDiscount()));
        assertEquals(0, BigDecimal.ZERO.compareTo(response.productDiscount()));
        assertEquals(0, new BigDecimal("2400000.00").compareTo(response.subtotalAmount()));
    }

    @Test
    void addItemHandlesIntegerMaxQuantityWithoutOverflowAndSyncRespectsMaxDistinctItems() {
        VariantSnapshot v1 = variant(100L, 10, true, "ACTIVE", "1000000", "900000");
        when(repo.getOrCreateAndLockCart(42L)).thenReturn(7L);
        when(repo.findAndLockVariantSnapshot(100L)).thenReturn(Optional.of(v1));
        when(repo.findQuantityInCart(7L, 100L)).thenReturn(Optional.of(1));

        BusinessException overflow = assertThrows(BusinessException.class,
                () -> service.addItem("user_cust", 100L, Integer.MAX_VALUE));
        assertEquals(ErrorCode.CART_EXCEEDS_STOCK, overflow.code());
        assertEquals(10, overflow.metadata().get("availableStock"));

        VariantSnapshot v2 = variant(101L, 5, true, "ACTIVE", "2000000", "1800000");
        Map<Long, Integer> existing = new java.util.LinkedHashMap<>();
        for (long i = 1; i <= CartService.MAX_CART_ITEMS - 1; i++) {
            existing.put(i, 1);
        }
        when(repo.recordSyncBatch(7L, "sync-max-items")).thenReturn(true);
        when(repo.findQuantitiesByCartId(7L)).thenReturn(existing);
        when(repo.findAndLockVariantSnapshotsByIds(anyCollection())).thenReturn(Map.of(100L, v1, 101L, v2));
        when(repo.findItemsByCartId(7L)).thenReturn(List.of(new CartItemRow(1L, 7L, 1, v1)));

        CartResponse synced = service.syncGuestCart("user_cust", "sync-max-items",
                List.of(new AddCartItemRequest(100L, 1), new AddCartItemRequest(101L, 1)));
        verify(repo).upsertItem(7L, 100L, 1);
        verify(repo, never()).upsertItem(eq(7L), eq(101L), anyInt());
        assertEquals(1, synced.warnings().size());
        assertEquals(ErrorCode.CART_LIMIT_EXCEEDED.name(), synced.warnings().get(0).code());
    }
}
