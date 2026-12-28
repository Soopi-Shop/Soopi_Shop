package vn.soopishop.inventory;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.PageMeta;
import vn.soopishop.inventory.InventoryDtos.InventorySkuItem;
import vn.soopishop.inventory.InventoryDtos.InventorySkuPage;
import vn.soopishop.inventory.InventoryDtos.InventorySkuSort;
import vn.soopishop.inventory.InventoryDtos.InventoryTransactionPage;
import vn.soopishop.inventory.InventoryDtos.InventoryTransactionView;
import vn.soopishop.inventory.InventoryDtos.StockAdjustmentRequest;
import vn.soopishop.inventory.InventoryDtos.StockInRequest;
import vn.soopishop.inventory.InventoryDtos.StockMutationResult;
import vn.soopishop.inventory.InventoryDtos.StockStatusFilter;
import vn.soopishop.inventory.InventoryDtos.TransactionType;
import vn.soopishop.inventory.InventoryRepository.LockedVariant;
import vn.soopishop.inventory.InventoryRepository.StockSummaryCounts;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Inventory management service (BF-07 / FR-INV-01..04 / BR-INV-01..02 / QM-QUAL-04).
 */
@Service
public class InventoryService {

    private static final int MAX_PAGE_SIZE = 100;
    private static final String DEFAULT_STOCK_IN_NOTE = "Nhập kho bổ sung";

    public record InventorySkuResult(InventorySkuPage page, PageMeta meta) {}

    private final InventoryRepository repository;
    private final UserAccountService accounts;

    public InventoryService(InventoryRepository repository, UserAccountService accounts) {
        this.repository = repository;
        this.accounts = accounts;
    }

    @Transactional(readOnly = true)
    public InventorySkuResult listSkus(String clerkUserId, String query, String stockFilterRaw,
                                       Boolean activeOnly, String sortRaw, int page, int size) {
        operator(clerkUserId);
        validatePagination(page, size);
        StockStatusFilter filter = parseStockFilter(stockFilterRaw);
        InventorySkuSort sort = InventorySkuSort.parse(sortRaw);

        StockSummaryCounts summary = repository.countSkuMetrics(query, filter, activeOnly);
        long total = summary.filteredCount();
        List<InventorySkuItem> items = total == 0
                ? List.of()
                : repository.findSkus(query, filter, activeOnly, sort, page, size);
        long totalPages = total == 0 ? 0 : (total + size - 1) / size;

        InventorySkuPage skuPage = new InventorySkuPage(
                items,
                page,
                size,
                total,
                totalPages,
                summary.lowStockCount(),
                summary.outOfStockCount()
        );
        return new InventorySkuResult(skuPage, PageMeta.of(page, size, total, sort.metaValue()));
    }

    @Transactional
    public StockMutationResult stockIn(String clerkUserId, StockInRequest request) {
        User actor = operator(clerkUserId);
        if (request == null || request.variantId() == null || request.quantity() == null || request.quantity() <= 0) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Số lượng nhập kho phải lớn hơn 0", null);
        }

        LockedVariant locked = repository.lockVariantForUpdate(request.variantId())
                .orElseThrow(() -> new BusinessException(ErrorCode.CATALOG_NOT_FOUND, "Không tìm thấy biến thể SKU", null));

        int before = locked.stockQuantity();
        int change = request.quantity();
        int after;
        try {
            after = Math.addExact(before, change);
        } catch (ArithmeticException ex) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Số lượng tồn kho vượt quá giới hạn cho phép", null);
        }

        repository.updateVariantStock(locked.variantId(), after);
        boolean productReopened = false;
        if (after > 0 && locked.active() && "OUT_OF_STOCK".equals(locked.productStatus())) {
            productReopened = repository.reopenProductIfOutOfStock(locked.productId());
        }

        String note = request.note() == null || request.note().isBlank()
                ? DEFAULT_STOCK_IN_NOTE
                : request.note().trim();

        long txId = repository.insertTransaction(
                locked.variantId(),
                null,
                TransactionType.STOCK_IN.name(),
                before,
                change,
                after,
                note,
                actor.getId()
        );

        InventorySkuItem updatedSku = repository.findSkuById(locked.variantId())
                .orElseThrow(() -> new BusinessException(ErrorCode.CATALOG_NOT_FOUND));
        InventoryTransactionView tx = repository.findTransactionById(txId)
                .orElseThrow(() -> new BusinessException(ErrorCode.SYS_INTERNAL_ERROR));

        return new StockMutationResult(updatedSku, tx, productReopened);
    }

    @Transactional
    public StockMutationResult adjustStock(String clerkUserId, StockAdjustmentRequest request) {
        User actor = operator(clerkUserId);
        if (request == null || request.variantId() == null || request.quantityChange() == null) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Thông tin điều chỉnh kiểm kê không hợp lệ", null);
        }
        int change = request.quantityChange();
        if (change == 0) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Số lượng điều chỉnh phải khác 0", null);
        }
        if (request.reason() == null || request.reason().isBlank()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Lý do điều chỉnh kiểm kê là bắt buộc", null);
        }
        String reason = request.reason().trim();

        LockedVariant locked = repository.lockVariantForUpdate(request.variantId())
                .orElseThrow(() -> new BusinessException(ErrorCode.CATALOG_NOT_FOUND, "Không tìm thấy biến thể SKU", null));

        int before = locked.stockQuantity();
        long afterLong = (long) before + change;
        if (afterLong < 0) {
            throw new BusinessException(
                    ErrorCode.VALIDATION_ERROR,
                    "Số lượng điều chỉnh giảm vượt quá tồn kho hiện tại (" + before + ")",
                    Map.of("currentStock", before, "quantityChange", change)
            );
        }
        if (afterLong > Integer.MAX_VALUE) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Số lượng tồn kho vượt quá giới hạn cho phép", null);
        }
        int after = (int) afterLong;

        repository.updateVariantStock(locked.variantId(), after);

        boolean productReopened = false;
        if (after > 0 && locked.active() && "OUT_OF_STOCK".equals(locked.productStatus())) {
            productReopened = repository.reopenProductIfOutOfStock(locked.productId());
        } else if (after == 0 && "ACTIVE".equals(locked.productStatus())) {
            repository.markProductOutOfStockIfNoActiveStock(locked.productId());
        }

        long txId = repository.insertTransaction(
                locked.variantId(),
                null,
                TransactionType.ADJUSTMENT.name(),
                before,
                change,
                after,
                reason,
                actor.getId()
        );

        InventorySkuItem updatedSku = repository.findSkuById(locked.variantId())
                .orElseThrow(() -> new BusinessException(ErrorCode.CATALOG_NOT_FOUND));
        InventoryTransactionView tx = repository.findTransactionById(txId)
                .orElseThrow(() -> new BusinessException(ErrorCode.SYS_INTERNAL_ERROR));

        return new StockMutationResult(updatedSku, tx, productReopened);
    }

    @Transactional(readOnly = true)
    public InventoryTransactionPage listTransactions(String clerkUserId, Long variantId, String query,
                                                     String transactionTypeRaw, int page, int size) {
        operator(clerkUserId);
        validatePagination(page, size);
        String transactionType = parseTransactionType(transactionTypeRaw);

        List<InventoryTransactionView> items = repository.findTransactions(variantId, query, transactionType, page, size);
        long total = repository.countTransactions(variantId, query, transactionType);
        long totalPages = total == 0 ? 0 : (total + size - 1) / size;

        return new InventoryTransactionPage(items, page, size, total, totalPages);
    }

    private User operator(String clerkUserId) {
        User user = accounts.loadOrProvision(clerkUserId);
        if (user.getStatus() == User.Status.LOCKED) {
            throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        }
        if (user.getRole() != User.Role.ADMIN && user.getRole() != User.Role.STAFF) {
            throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        }
        return user;
    }

    private static void validatePagination(int page, int size) {
        if (page < 0 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new BusinessException(
                    ErrorCode.VALIDATION_ERROR,
                    "Tham số phân trang không hợp lệ (page >= 0, 1 <= size <= " + MAX_PAGE_SIZE + ")",
                    null
            );
        }
    }

    private static StockStatusFilter parseStockFilter(String raw) {
        if (raw == null || raw.isBlank()) {
            return StockStatusFilter.ALL;
        }
        try {
            return StockStatusFilter.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Bộ lọc tồn kho không hợp lệ", null);
        }
    }

    private static String parseTransactionType(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return TransactionType.valueOf(raw.trim().toUpperCase(Locale.ROOT)).name();
        } catch (IllegalArgumentException ex) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Loại giao dịch kho không hợp lệ", null);
        }
    }
}
