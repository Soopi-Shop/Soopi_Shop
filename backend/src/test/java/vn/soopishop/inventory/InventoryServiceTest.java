package vn.soopishop.inventory;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.inventory.InventoryDtos.InventorySkuItem;
import vn.soopishop.inventory.InventoryDtos.InventoryTransactionView;
import vn.soopishop.inventory.InventoryDtos.StockAdjustmentRequest;
import vn.soopishop.inventory.InventoryDtos.StockInRequest;
import vn.soopishop.inventory.InventoryDtos.StockMutationResult;
import vn.soopishop.inventory.InventoryRepository.LockedVariant;
import vn.soopishop.inventory.InventoryRepository.StockSummaryCounts;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class InventoryServiceTest {

    private InventoryRepository repository;
    private UserAccountService accounts;
    private InventoryService service;
    private User staff;

    @BeforeEach
    void setup() {
        repository = mock(InventoryRepository.class);
        accounts = mock(UserAccountService.class);
        service = new InventoryService(repository, accounts);

        staff = new User();
        staff.setId(7L);
        staff.setRole(User.Role.STAFF);
        staff.setStatus(User.Status.ACTIVE);
        when(accounts.loadOrProvision("staff_1")).thenReturn(staff);
    }

    @Test
    void customerIsForbidden() {
        User customer = new User();
        customer.setId(9L);
        customer.setRole(User.Role.CUSTOMER);
        customer.setStatus(User.Status.ACTIVE);
        when(accounts.loadOrProvision("cust_1")).thenReturn(customer);

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.listSkus("cust_1", "", "ALL", null, null, 0, 20));
        assertEquals(ErrorCode.AUTH_FORBIDDEN, ex.code());
    }

    @Test
    void listSkusRejectsInvalidSort() {
        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.listSkus("staff_1", "", "ALL", null, "name; DROP TABLE products", 0, 20));
        assertEquals(ErrorCode.VALIDATION_ERROR, ex.code());
        verifyNoInteractions(repository);
    }

    @Test
    void lockedOperatorWithInvalidSortReceivesAccountLocked() {
        User locked = new User();
        locked.setId(8L);
        locked.setRole(User.Role.STAFF);
        locked.setStatus(User.Status.LOCKED);
        when(accounts.loadOrProvision("locked_staff")).thenReturn(locked);

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.listSkus("locked_staff", "", "ALL", null, "unknown,asc", 0, 20));
        assertEquals(ErrorCode.AUTH_ACCOUNT_LOCKED, ex.code());
        verifyNoInteractions(repository);
    }

    @Test
    void listSkusReturnsPageAndParsedSortMeta() {
        when(repository.countSkuMetrics("", InventoryDtos.StockStatusFilter.ALL, null))
                .thenReturn(new StockSummaryCounts(0, 0, 0));

        InventoryService.InventorySkuResult result = service.listSkus("staff_1", "", "ALL", null, "price,desc", 0, 20);
        assertEquals(List.of(), result.page().items());
        assertEquals(0L, result.page().totalElements());
        assertEquals("price,desc", result.meta().sort());
        assertEquals(0, result.meta().page());
        assertEquals(20, result.meta().size());
    }

    @Test
    void stockInAddsQuantityLogsTransactionAndReopensOutOfStockProduct() {
        LockedVariant locked = new LockedVariant(
                10L, 100L, "AMD Ryzen 7 7800X3D", "OUT_OF_STOCK", "CPU", "AMD",
                "AMD-7800X3D", "Box", 0, 5, true, new BigDecimal("9900000"));
        when(repository.lockVariantForUpdate(10L)).thenReturn(Optional.of(locked));
        when(repository.reopenProductIfOutOfStock(100L)).thenReturn(true);
        when(repository.insertTransaction(eq(10L), isNull(), eq("STOCK_IN"), eq(0), eq(12), eq(12), eq("Lô nhập #01"), eq(7L)))
                .thenReturn(501L);

        InventorySkuItem updatedSku = new InventorySkuItem(
                10L, 100L, "AMD Ryzen 7 7800X3D", "ACTIVE", "CPU", "AMD",
                "AMD-7800X3D", "Box", 12, 5, true, false, false, new BigDecimal("9900000"), OffsetDateTime.now());
        when(repository.findSkuById(10L)).thenReturn(Optional.of(updatedSku));

        InventoryTransactionView txView = new InventoryTransactionView(
                501L, 10L, "AMD-7800X3D", "AMD Ryzen 7 7800X3D", "Box", null,
                "STOCK_IN", 0, 12, 12, "Lô nhập #01", 7L, "Staff One", "staff@soopi.vn", OffsetDateTime.now());
        when(repository.findTransactionById(501L)).thenReturn(Optional.of(txView));

        StockMutationResult result = service.stockIn("staff_1", new StockInRequest(10L, 12, "  Lô nhập #01  "));

        assertTrue(result.productReopened());
        assertEquals(12, result.sku().stockQuantity());
        assertEquals("ACTIVE", result.sku().productStatus());
        assertEquals("STOCK_IN", result.transaction().transactionType());
        verify(repository).updateVariantStock(10L, 12);
        verify(repository).reopenProductIfOutOfStock(100L);
    }

    @Test
    void stockInDoesNotReopenInactiveProduct() {
        LockedVariant locked = new LockedVariant(
                11L, 101L, "Legacy GPU", "INACTIVE", "GPU", "NVIDIA",
                "NV-OLD", "Default", 0, 5, true, new BigDecimal("5000000"));
        when(repository.lockVariantForUpdate(11L)).thenReturn(Optional.of(locked));
        when(repository.insertTransaction(eq(11L), isNull(), eq("STOCK_IN"), eq(0), eq(5), eq(5), eq("Nhập kho bổ sung"), eq(7L)))
                .thenReturn(502L);
        when(repository.findSkuById(11L)).thenReturn(Optional.of(new InventorySkuItem(
                11L, 101L, "Legacy GPU", "INACTIVE", "GPU", "NVIDIA",
                "NV-OLD", "Default", 5, 5, true, true, false, new BigDecimal("5000000"), OffsetDateTime.now())));
        when(repository.findTransactionById(502L)).thenReturn(Optional.of(new InventoryTransactionView(
                502L, 11L, "NV-OLD", "Legacy GPU", "Default", null,
                "STOCK_IN", 0, 5, 5, "Nhập kho bổ sung", 7L, "Staff One", "staff@soopi.vn", OffsetDateTime.now())));

        StockMutationResult result = service.stockIn("staff_1", new StockInRequest(11L, 5, "   "));

        assertFalse(result.productReopened());
        verify(repository, never()).reopenProductIfOutOfStock(anyLong());
    }

    @Test
    void stockInDoesNotReopenProductWhenVariantIsInactive() {
        LockedVariant locked = new LockedVariant(
                12L, 102L, "Inactive Variant Product", "OUT_OF_STOCK", "CPU", "AMD",
                "AMD-OFF", "Tray", 0, 5, false, new BigDecimal("5000000"));
        when(repository.lockVariantForUpdate(12L)).thenReturn(Optional.of(locked));
        when(repository.insertTransaction(eq(12L), isNull(), eq("STOCK_IN"), eq(0), eq(5), eq(5), eq("Nhập kho bổ sung"), eq(7L)))
                .thenReturn(504L);
        when(repository.findSkuById(12L)).thenReturn(Optional.of(new InventorySkuItem(
                12L, 102L, "Inactive Variant Product", "OUT_OF_STOCK", "CPU", "AMD",
                "AMD-OFF", "Tray", 5, 5, false, true, false, new BigDecimal("5000000"), OffsetDateTime.now())));
        when(repository.findTransactionById(504L)).thenReturn(Optional.of(new InventoryTransactionView(
                504L, 12L, "AMD-OFF", "Inactive Variant Product", "Tray", null,
                "STOCK_IN", 0, 5, 5, "Nhập kho bổ sung", 7L, "Staff One", "staff@soopi.vn", OffsetDateTime.now())));

        StockMutationResult result = service.stockIn("staff_1", new StockInRequest(12L, 5, null));

        assertFalse(result.productReopened());
        verify(repository, never()).reopenProductIfOutOfStock(anyLong());
    }

    @Test
    void adjustStockRejectsNegativeResultAndZeroChangeAndBlankReason() {
        BusinessException zeroEx = assertThrows(BusinessException.class,
                () -> service.adjustStock("staff_1", new StockAdjustmentRequest(10L, 0, "Kiểm kê")));
        assertEquals(ErrorCode.VALIDATION_ERROR, zeroEx.code());

        BusinessException blankReasonEx = assertThrows(BusinessException.class,
                () -> service.adjustStock("staff_1", new StockAdjustmentRequest(10L, -1, "   ")));
        assertEquals(ErrorCode.VALIDATION_ERROR, blankReasonEx.code());

        LockedVariant locked = new LockedVariant(
                10L, 100L, "AMD Ryzen 7 7800X3D", "ACTIVE", "CPU", "AMD",
                "AMD-7800X3D", "Box", 3, 5, true, new BigDecimal("9900000"));
        when(repository.lockVariantForUpdate(10L)).thenReturn(Optional.of(locked));

        BusinessException negEx = assertThrows(BusinessException.class,
                () -> service.adjustStock("staff_1", new StockAdjustmentRequest(10L, -4, "Hư hỏng khi kiểm kê")));
        assertEquals(ErrorCode.VALIDATION_ERROR, negEx.code());
        verify(repository, never()).updateVariantStock(anyLong(), anyInt());
        verify(repository, never()).insertTransaction(anyLong(), any(), anyString(), anyInt(), anyInt(), anyInt(), anyString(), anyLong());
    }

    @Test
    void adjustStockAllowsValidDecreaseWithReason() {
        LockedVariant locked = new LockedVariant(
                10L, 100L, "AMD Ryzen 7 7800X3D", "ACTIVE", "CPU", "AMD",
                "AMD-7800X3D", "Box", 5, 5, true, new BigDecimal("9900000"));
        when(repository.lockVariantForUpdate(10L)).thenReturn(Optional.of(locked));
        when(repository.insertTransaction(eq(10L), isNull(), eq("ADJUSTMENT"), eq(5), eq(-2), eq(3), eq("Hàng lỗi móp hộp"), eq(7L)))
                .thenReturn(503L);
        when(repository.findSkuById(10L)).thenReturn(Optional.of(new InventorySkuItem(
                10L, 100L, "AMD Ryzen 7 7800X3D", "ACTIVE", "CPU", "AMD",
                "AMD-7800X3D", "Box", 3, 5, true, true, false, new BigDecimal("9900000"), OffsetDateTime.now())));
        when(repository.findTransactionById(503L)).thenReturn(Optional.of(new InventoryTransactionView(
                503L, 10L, "AMD-7800X3D", "AMD Ryzen 7 7800X3D", "Box", null,
                "ADJUSTMENT", 5, -2, 3, "Hàng lỗi móp hộp", 7L, "Staff One", "staff@soopi.vn", OffsetDateTime.now())));

        StockMutationResult result = service.adjustStock("staff_1", new StockAdjustmentRequest(10L, -2, "  Hàng lỗi móp hộp  "));

        assertEquals(3, result.sku().stockQuantity());
        assertEquals(-2, result.transaction().quantityChange());
        verify(repository).updateVariantStock(10L, 3);
        verify(repository, never()).markProductOutOfStockIfNoActiveStock(anyLong());
    }

    @Test
    void adjustStockToZeroMarksProductOutOfStockAndPositiveAdjustReopens() {
        LockedVariant activeToZero = new LockedVariant(
                10L, 100L, "AMD Ryzen 7 7800X3D", "ACTIVE", "CPU", "AMD",
                "AMD-7800X3D", "Box", 2, 5, true, new BigDecimal("9900000"));
        when(repository.lockVariantForUpdate(10L)).thenReturn(Optional.of(activeToZero));
        when(repository.insertTransaction(eq(10L), isNull(), eq("ADJUSTMENT"), eq(2), eq(-2), eq(0), eq("Hỏng toàn bộ"), eq(7L)))
                .thenReturn(505L);
        when(repository.findSkuById(10L)).thenReturn(Optional.of(new InventorySkuItem(
                10L, 100L, "AMD Ryzen 7 7800X3D", "OUT_OF_STOCK", "CPU", "AMD",
                "AMD-7800X3D", "Box", 0, 5, true, true, true, new BigDecimal("9900000"), OffsetDateTime.now())));
        when(repository.findTransactionById(505L)).thenReturn(Optional.of(new InventoryTransactionView(
                505L, 10L, "AMD-7800X3D", "AMD Ryzen 7 7800X3D", "Box", null,
                "ADJUSTMENT", 2, -2, 0, "Hỏng toàn bộ", 7L, "Staff One", "staff@soopi.vn", OffsetDateTime.now())));

        StockMutationResult zeroRes = service.adjustStock("staff_1", new StockAdjustmentRequest(10L, -2, "Hỏng toàn bộ"));
        assertEquals(0, zeroRes.sku().stockQuantity());
        verify(repository).markProductOutOfStockIfNoActiveStock(100L);

        LockedVariant oosToPositive = new LockedVariant(
                10L, 100L, "AMD Ryzen 7 7800X3D", "OUT_OF_STOCK", "CPU", "AMD",
                "AMD-7800X3D", "Box", 0, 5, true, new BigDecimal("9900000"));
        when(repository.lockVariantForUpdate(10L)).thenReturn(Optional.of(oosToPositive));
        when(repository.reopenProductIfOutOfStock(100L)).thenReturn(true);
        when(repository.insertTransaction(eq(10L), isNull(), eq("ADJUSTMENT"), eq(0), eq(3), eq(3), eq("Tìm thấy hàng tồn"), eq(7L)))
                .thenReturn(506L);
        when(repository.findSkuById(10L)).thenReturn(Optional.of(new InventorySkuItem(
                10L, 100L, "AMD Ryzen 7 7800X3D", "ACTIVE", "CPU", "AMD",
                "AMD-7800X3D", "Box", 3, 5, true, true, false, new BigDecimal("9900000"), OffsetDateTime.now())));
        when(repository.findTransactionById(506L)).thenReturn(Optional.of(new InventoryTransactionView(
                506L, 10L, "AMD-7800X3D", "AMD Ryzen 7 7800X3D", "Box", null,
                "ADJUSTMENT", 0, 3, 3, "Tìm thấy hàng tồn", 7L, "Staff One", "staff@soopi.vn", OffsetDateTime.now())));

        StockMutationResult reopenRes = service.adjustStock("staff_1", new StockAdjustmentRequest(10L, 3, "Tìm thấy hàng tồn"));
        assertTrue(reopenRes.productReopened());
        verify(repository).reopenProductIfOutOfStock(100L);
    }
}
