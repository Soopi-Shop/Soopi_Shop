package vn.soopishop.cart;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;

/** Cart API request/response contracts — API-CART-01..05 (SOOPI-API-CON-01, Bảng 9, 25, 26). */
public final class CartDtos {
    private CartDtos() {}

    public record AddCartItemRequest(
            @NotNull(message = "variantId không được để trống")
            @Positive(message = "variantId phải lớn hơn 0")
            Long variantId,
            @NotNull(message = "Số lượng không được để trống")
            @Min(value = 1, message = "Số lượng phải lớn hơn 0")
            Integer quantity) {}

    public record UpdateCartItemRequest(
            @NotNull(message = "Số lượng không được để trống")
            @Min(value = 1, message = "Số lượng phải lớn hơn 0")
            Integer quantity) {}

    public record SyncCartRequest(
            @Size(max = 100, message = "syncId tối đa 100 ký tự")
            String syncId,
            @NotNull(message = "Danh sách sản phẩm không được để trống")
            @Size(max = 50, message = "Tối đa 50 sản phẩm mỗi lần đồng bộ")
            List<@NotNull @Valid AddCartItemRequest> items) {

        public SyncCartRequest(List<AddCartItemRequest> items) {
            this(null, items);
        }
    }

    public record QuoteCartRequest(
            @NotNull(message = "Danh sách sản phẩm không được để trống")
            @Size(max = 50, message = "Tối đa 50 sản phẩm mỗi lần tính tạm")
            List<@NotNull @Valid AddCartItemRequest> items) {}

    public record CartItemResponse(
            long cartItemId,
            long variantId,
            long productId,
            String productName,
            String productSlug,
            String variantName,
            String sku,
            BigDecimal listPrice,
            BigDecimal salePrice,
            int quantity,
            int availableStock,
            BigDecimal lineListTotal,
            BigDecimal lineDiscount,
            BigDecimal lineSubtotal,
            String imageUrl,
            boolean available,
            String statusMessage) {}

    public record CartWarning(
            long variantId,
            String code,
            String message,
            Integer availableStock) {}

    public record CartResponse(
            Long cartId,
            List<CartItemResponse> items,
            BigDecimal originalSubtotal,
            BigDecimal productDiscount,
            BigDecimal subtotalAmount,
            int totalItems,
            boolean hasUnavailableItems,
            List<CartWarning> warnings) {}

    /** Active selectable variants for quick add-to-cart flows on product listing / detail / compare pages. */
    public record ProductVariantOption(
            long id,
            long productId,
            String productName,
            String productSlug,
            String sku,
            String variantName,
            BigDecimal listPrice,
            BigDecimal salePrice,
            int stockQuantity,
            String imageUrl) {}
}
