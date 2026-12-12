package vn.soopishop.cart;

import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.cart.CartDtos.AddCartItemRequest;
import vn.soopishop.cart.CartDtos.CartResponse;
import vn.soopishop.cart.CartDtos.ProductVariantOption;
import vn.soopishop.cart.CartDtos.QuoteCartRequest;
import vn.soopishop.cart.CartDtos.SyncCartRequest;
import vn.soopishop.cart.CartDtos.UpdateCartItemRequest;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.util.List;
import java.util.Map;

/**
 * Shopping cart APIs (BF-03, N1-34):
 *
 * <ul>
 *   <li>API-CART-01 {@code GET /api/v1/cart}</li>
 *   <li>API-CART-02 {@code POST /api/v1/cart/items}</li>
 *   <li>API-CART-03 {@code PATCH /api/v1/cart/items/{cartItemId}}</li>
 *   <li>API-CART-04 {@code DELETE /api/v1/cart/items/{cartItemId}}</li>
 *   <li>API-CART-05 {@code POST /api/v1/cart/sync}</li>
 *   <li>Public helpers: {@code POST /api/v1/cart/quote} (Guest BR-CART-01 pricing/stock check)
 *       and {@code GET /api/v1/products/{productId}/variants}</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1")
public class CartController {

    private final CartService cart;

    public CartController(CartService cart) {
        this.cart = cart;
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @GetMapping("/cart")
    public ApiResponse<CartResponse> getCart(Authentication auth) {
        return ApiResponse.ok("Lấy giỏ hàng thành công", cart.getCart(auth.getName()));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PostMapping("/cart/items")
    public ApiResponse<CartResponse> addItem(Authentication auth, @Valid @RequestBody AddCartItemRequest request) {
        return ApiResponse.ok("Thêm sản phẩm vào giỏ hàng thành công",
                cart.addItem(auth.getName(), request.variantId(), request.quantity()));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PatchMapping("/cart/items/{cartItemId}")
    public ApiResponse<CartResponse> updateItem(Authentication auth,
                                                @PathVariable long cartItemId,
                                                @Valid @RequestBody UpdateCartItemRequest request) {
        return ApiResponse.ok("Cập nhật số lượng sản phẩm thành công",
                cart.updateItem(auth.getName(), cartItemId, request.quantity()));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @DeleteMapping("/cart/items/{cartItemId}")
    public ApiResponse<CartResponse> removeItem(Authentication auth, @PathVariable long cartItemId) {
        return ApiResponse.ok("Xóa sản phẩm khỏi giỏ hàng thành công",
                cart.removeItem(auth.getName(), cartItemId));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PostMapping("/cart/sync")
    public ApiResponse<CartResponse> sync(
            Authentication auth,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody SyncCartRequest request) {
        String syncId = resolveSyncId(request.syncId(), idempotencyKey);
        return ApiResponse.ok("Đồng bộ giỏ hàng thành công",
                cart.syncGuestCart(auth.getName(), syncId, request.items()));
    }

    @PostMapping("/cart/quote")
    public ApiResponse<CartResponse> quoteGuestCart(@Valid @RequestBody QuoteCartRequest request) {
        return ApiResponse.ok("Tính toán giỏ hàng tạm thành công", cart.quoteGuestCart(request.items()));
    }

    private static String resolveSyncId(String bodySyncId, String headerKey) {
        String fromBody = bodySyncId == null ? null : bodySyncId.trim();
        String fromHeader = headerKey == null ? null : headerKey.trim();
        if (bodySyncId != null && fromBody.isEmpty()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "syncId không được để trống", Map.of("field", "syncId"));
        }
        if (headerKey != null && fromHeader.isEmpty()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "Idempotency-Key không được để trống", Map.of("field", "syncId"));
        }
        if (fromBody != null && fromHeader != null && !fromBody.equals(fromHeader)) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "syncId trong nội dung và header Idempotency-Key không khớp", Map.of("field", "syncId"));
        }
        return fromBody != null ? fromBody : fromHeader;
    }

    @GetMapping("/products/{productId}/variants")
    public ApiResponse<List<ProductVariantOption>> productVariants(@PathVariable long productId) {
        return ApiResponse.ok("Lấy danh sách biến thể thành công", cart.productVariants(productId));
    }
}
