package vn.soopishop.inventory;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;

/** DTOs for Inventory Management (BF-07 / FR-INV-01..04). */
public final class InventoryDtos {

    private InventoryDtos() {
    }

    public enum StockStatusFilter {
        ALL,
        LOW_STOCK,
        OUT_OF_STOCK,
        IN_STOCK
    }

    public enum TransactionType {
        STOCK_IN,
        ADJUSTMENT,
        ORDER_DEDUCT,
        ORDER_CANCEL_RESTOCK
    }

    public enum InventorySkuSort {
        DEFAULT(
                "outOfStock,desc;lowStock,desc;stockQuantity,asc",
                """
                ORDER BY (v.stock_quantity = 0) DESC,
                         (v.stock_quantity <= v.low_stock_threshold) DESC,
                         v.stock_quantity ASC,
                         v.id ASC
                """
        ),
        NAME_ASC(
                "name,asc",
                """
                ORDER BY p.name COLLATE "vi-x-icu" ASC,
                         v.variant_name COLLATE "vi-x-icu" ASC,
                         v.id ASC
                """
        ),
        NAME_DESC(
                "name,desc",
                """
                ORDER BY p.name COLLATE "vi-x-icu" DESC,
                         v.variant_name COLLATE "vi-x-icu" DESC,
                         v.id DESC
                """
        ),
        PRICE_ASC(
                "price,asc",
                "ORDER BY v.sale_price ASC, v.id ASC"
        ),
        PRICE_DESC(
                "price,desc",
                "ORDER BY v.sale_price DESC, v.id DESC"
        ),
        STOCK_ASC(
                "stock,asc",
                "ORDER BY v.stock_quantity ASC, v.id ASC"
        ),
        STOCK_DESC(
                "stock,desc",
                "ORDER BY v.stock_quantity DESC, v.id DESC"
        );

        private final String metaValue;
        private final String orderByClause;

        InventorySkuSort(String metaValue, String orderByClause) {
            this.metaValue = metaValue;
            this.orderByClause = orderByClause;
        }

        public String metaValue() {
            return metaValue;
        }

        public String orderByClause() {
            return orderByClause;
        }

        public static InventorySkuSort parse(String raw) {
            if (raw == null || raw.isBlank()) {
                return DEFAULT;
            }
            return switch (raw.trim().toLowerCase(Locale.ROOT)) {
                case "name,asc" -> NAME_ASC;
                case "name,desc" -> NAME_DESC;
                case "price,asc" -> PRICE_ASC;
                case "price,desc" -> PRICE_DESC;
                case "stock,asc" -> STOCK_ASC;
                case "stock,desc" -> STOCK_DESC;
                default -> throw new BusinessException(
                        ErrorCode.VALIDATION_ERROR,
                        "Tham số sắp xếp tồn kho không hợp lệ",
                        null
                );
            };
        }
    }

    public record InventorySkuItem(
            long variantId,
            long productId,
            String productName,
            String productStatus,
            String categoryName,
            String brandName,
            String sku,
            String variantName,
            int stockQuantity,
            int lowStockThreshold,
            boolean active,
            boolean lowStock,
            boolean outOfStock,
            BigDecimal salePrice,
            OffsetDateTime updatedAt
    ) {
    }

    public record InventorySkuPage(
            List<InventorySkuItem> items,
            int page,
            int size,
            long totalElements,
            long totalPages,
            long lowStockCount,
            long outOfStockCount
    ) {
    }

    public record StockInRequest(
            @NotNull(message = "Vui lòng chọn biến thể SKU")
            @Positive(message = "Mã biến thể SKU không hợp lệ")
            Long variantId,

            @NotNull(message = "Số lượng nhập kho không được để trống")
            @Min(value = 1, message = "Số lượng nhập kho phải lớn hơn hoặc bằng 1")
            @Max(value = 100000, message = "Số lượng nhập kho tối đa 100.000 mỗi lần")
            Integer quantity,

            @Size(max = 500, message = "Ghi chú lô nhập tối đa 500 ký tự")
            String note
    ) {
    }

    public record StockAdjustmentRequest(
            @NotNull(message = "Vui lòng chọn biến thể SKU")
            @Positive(message = "Mã biến thể SKU không hợp lệ")
            Long variantId,

            @NotNull(message = "Số lượng điều chỉnh không được để trống")
            @Min(value = -100000, message = "Số lượng điều chỉnh tối thiểu -100.000")
            @Max(value = 100000, message = "Số lượng điều chỉnh tối đa 100.000")
            Integer quantityChange,

            @NotBlank(message = "Lý do điều chỉnh kiểm kê là bắt buộc")
            @Size(max = 500, message = "Lý do điều chỉnh tối đa 500 ký tự")
            String reason
    ) {
    }

    public record InventoryTransactionView(
            long id,
            long variantId,
            String sku,
            String productName,
            String variantName,
            Long orderId,
            String transactionType,
            int quantityBefore,
            int quantityChange,
            int quantityAfter,
            String note,
            long performedById,
            String performedByName,
            String performedByEmail,
            OffsetDateTime createdAt
    ) {
    }

    public record InventoryTransactionPage(
            List<InventoryTransactionView> items,
            int page,
            int size,
            long totalElements,
            long totalPages
    ) {
    }

    public record StockMutationResult(
            InventorySkuItem sku,
            InventoryTransactionView transaction,
            boolean productReopened
    ) {
    }
}
