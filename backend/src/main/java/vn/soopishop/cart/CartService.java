package vn.soopishop.cart;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.cart.CartDtos.AddCartItemRequest;
import vn.soopishop.cart.CartDtos.CartItemResponse;
import vn.soopishop.cart.CartDtos.CartResponse;
import vn.soopishop.cart.CartDtos.CartWarning;
import vn.soopishop.cart.CartDtos.ProductVariantOption;
import vn.soopishop.cart.CartRepository.CartItemRow;
import vn.soopishop.cart.CartRepository.VariantSnapshot;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Customer cart & live pricing/stock validation (BF-03, N1-34).
 *
 * <p>All quantities, unit prices, discounts and subtotals are computed exclusively on the backend (BR-CART-01).
 * Any mutation that exceeds live {@code product_variants.stock_quantity} is rejected with {@code CART_EXCEEDS_STOCK}
 * and {@code availableStock} in error metadata.</p>
 */
@Service
public class CartService {

    public static final int MAX_CART_ITEMS = 50;
    public static final int MAX_SYNC_ID_LENGTH = 100;
    private static final BigDecimal ZERO = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);

    private final CartRepository repository;
    private final UserAccountService accounts;

    public CartService(CartRepository repository, UserAccountService accounts) {
        this.repository = repository;
        this.accounts = accounts;
    }

    @Transactional(readOnly = true)
    public CartResponse getCart(String clerkUserId) {
        User user = customer(clerkUserId);
        return repository.findCartIdByUserId(user.getId())
                .map(cartId -> buildCartResponse(cartId, repository.findItemsByCartId(cartId), List.of()))
                .orElseGet(CartService::emptyCart);
    }

    @Transactional
    public CartResponse addItem(String clerkUserId, long variantId, int quantity) {
        User user = customer(clerkUserId);
        validateQuantity(quantity);

        // Always lock the cart row first, then lock & read variant stock (FOR SHARE OF v)
        // so stock validation uses a consistent snapshot coordinated with concurrent stock updates.
        long cartId = repository.getOrCreateAndLockCart(user.getId());
        VariantSnapshot variant = requireSellableVariantLocked(variantId);

        int existingQty = repository.findQuantityInCart(cartId, variantId).orElse(0);
        if (existingQty == 0 && repository.countItemsInCart(cartId) >= MAX_CART_ITEMS) {
            throw new BusinessException(ErrorCode.CART_LIMIT_EXCEEDED,
                    "Giỏ hàng chỉ chứa tối đa " + MAX_CART_ITEMS + " loại sản phẩm",
                    Map.of("maxItems", MAX_CART_ITEMS));
        }
        long desiredQty = (long) existingQty + quantity;
        ensureWithinStock(variant.stockQuantity(), desiredQty, existingQty);

        repository.upsertItem(cartId, variantId, (int) desiredQty);
        repository.touchCart(cartId);
        return buildCartResponse(cartId, repository.findItemsByCartId(cartId), List.of());
    }

    @Transactional
    public CartResponse updateItem(String clerkUserId, long cartItemId, int quantity) {
        User user = customer(clerkUserId);
        validateQuantity(quantity);

        long cartId = repository.findAndLockCartIdByUserId(user.getId())
                .orElseThrow(() -> new BusinessException(ErrorCode.CART_ITEM_NOT_FOUND));
        CartItemRow existing = repository.findItemForUserLockingVariant(cartItemId, user.getId())
                .orElseThrow(() -> new BusinessException(ErrorCode.CART_ITEM_NOT_FOUND));

        VariantSnapshot variant = existing.variant();
        if (!variant.sellable()) {
            throw new BusinessException(ErrorCode.CART_ITEM_INACTIVE);
        }
        ensureWithinStock(variant.stockQuantity(), quantity, null);

        repository.updateItemQuantity(cartItemId, cartId, quantity);
        repository.touchCart(cartId);
        return buildCartResponse(cartId, repository.findItemsByCartId(cartId), List.of());
    }

    @Transactional
    public CartResponse removeItem(String clerkUserId, long cartItemId) {
        User user = customer(clerkUserId);

        long cartId = repository.findAndLockCartIdByUserId(user.getId())
                .orElseThrow(() -> new BusinessException(ErrorCode.CART_ITEM_NOT_FOUND));
        int deleted = repository.deleteItem(cartItemId, cartId);
        if (deleted == 0) {
            throw new BusinessException(ErrorCode.CART_ITEM_NOT_FOUND);
        }
        repository.touchCart(cartId);
        return buildCartResponse(cartId, repository.findItemsByCartId(cartId), List.of());
    }

    @Transactional
    public CartResponse syncGuestCart(String clerkUserId, String syncId, List<AddCartItemRequest> items) {
        User user = customer(clerkUserId);
        Map<Long, Long> requestedByVariant = mergeRequestedQuantities(items);
        String normalizedSyncId = normalizeSyncId(syncId, !requestedByVariant.isEmpty());
        if (requestedByVariant.isEmpty()) {
            return getCart(clerkUserId);
        }

        long cartId = repository.getOrCreateAndLockCart(user.getId());
        // Record the batch ID in the same transaction so retrying a batch whose HTTP response was lost
        // is applied at most once, never doubles item quantities, and still returns the original sync warnings.
        if (!repository.recordSyncBatch(cartId, normalizedSyncId)) {
            List<CartWarning> savedWarnings = repository.findSyncBatchWarnings(cartId, normalizedSyncId);
            return buildCartResponse(cartId, repository.findItemsByCartId(cartId),
                    savedWarnings != null ? savedWarnings : List.of());
        }

        // Lock variants in ascending ID order (FOR SHARE OF v) after locking the cart row.
        Map<Long, VariantSnapshot> variants = repository.findAndLockVariantSnapshotsByIds(requestedByVariant.keySet());
        Map<Long, Integer> existingByVariant = new LinkedHashMap<>(repository.findQuantitiesByCartId(cartId));
        List<CartWarning> syncWarnings = new ArrayList<>();

        for (Map.Entry<Long, Long> entry : requestedByVariant.entrySet()) {
            long variantId = entry.getKey();
            long guestQty = entry.getValue();
            VariantSnapshot variant = variants.get(variantId);
            // Do not disclose names/prices/stock of hidden/draft/inactive catalog items.
            if (variant == null || !variant.sellable()) {
                syncWarnings.add(new CartWarning(variantId, ErrorCode.CART_ITEM_INACTIVE.name(),
                        "Một sản phẩm trong giỏ tạm đã ngừng kinh doanh hoặc không còn tồn tại nên không thể đồng bộ", 0));
                continue;
            }
            if (variant.stockQuantity() <= 0) {
                syncWarnings.add(new CartWarning(variantId, ErrorCode.CART_EXCEEDS_STOCK.name(),
                        variantLabel(variant) + " hiện đã hết hàng", 0));
                continue;
            }

            boolean isNewLine = !existingByVariant.containsKey(variantId);
            if (isNewLine && existingByVariant.size() >= MAX_CART_ITEMS) {
                syncWarnings.add(new CartWarning(variantId, ErrorCode.CART_LIMIT_EXCEEDED.name(),
                        "Giỏ hàng đã đạt giới hạn tối đa " + MAX_CART_ITEMS + " loại sản phẩm, một số sản phẩm chưa được đồng bộ",
                        variant.stockQuantity()));
                continue;
            }

            int existingQty = existingByVariant.getOrDefault(variantId, 0);
            long mergedQty = Math.min((long) Integer.MAX_VALUE, (long) existingQty + guestQty);
            if (mergedQty > variant.stockQuantity()) {
                int capped = variant.stockQuantity();
                repository.upsertItem(cartId, variantId, capped);
                existingByVariant.put(variantId, capped);
                syncWarnings.add(new CartWarning(variantId, ErrorCode.CART_EXCEEDS_STOCK.name(),
                        variantLabel(variant) + " chỉ còn " + capped + " sản phẩm trong kho, đã điều chỉnh số lượng",
                        capped));
            } else {
                int finalQty = (int) mergedQty;
                repository.upsertItem(cartId, variantId, finalQty);
                existingByVariant.put(variantId, finalQty);
            }
        }

        repository.saveSyncBatchWarnings(cartId, normalizedSyncId, syncWarnings);
        repository.touchCart(cartId);
        return buildCartResponse(cartId, repository.findItemsByCartId(cartId), syncWarnings);
    }

    /**
     * Read-only backend pricing and stock verification for a guest's temporary cart (BR-CART-01).
     * Never trusts client prices or totals, and never leaks details of hidden/inactive catalog items.
     */
    @Transactional(readOnly = true)
    public CartResponse quoteGuestCart(List<AddCartItemRequest> items) {
        Map<Long, Long> requestedByVariant = mergeRequestedQuantities(items);
        if (requestedByVariant.isEmpty()) {
            return emptyCart();
        }

        Map<Long, VariantSnapshot> variants = repository.findVariantSnapshotsByIds(requestedByVariant.keySet());
        List<CartItemRow> virtualRows = new ArrayList<>();
        List<CartWarning> unavailableWarnings = new ArrayList<>();

        for (Map.Entry<Long, Long> entry : requestedByVariant.entrySet()) {
            long variantId = entry.getKey();
            int qty = (int) Math.min(Integer.MAX_VALUE, entry.getValue());
            VariantSnapshot variant = variants.get(variantId);
            // Treat missing and hidden/inactive items identically to prevent catalog enumeration/disclosure.
            if (variant == null || !variant.sellable()) {
                unavailableWarnings.add(new CartWarning(variantId, ErrorCode.CART_ITEM_INACTIVE.name(),
                        "Một sản phẩm trong giỏ tạm đã ngừng kinh doanh hoặc không còn tồn tại", 0));
                continue;
            }
            virtualRows.add(new CartItemRow(variantId, 0L, qty, variant));
        }

        return buildCartResponse(null, virtualRows, unavailableWarnings);
    }

    @Transactional(readOnly = true)
    public List<ProductVariantOption> productVariants(long productId) {
        if (productId <= 0 || !repository.productIsPubliclyVisible(productId)) {
            throw new BusinessException(ErrorCode.CATALOG_NOT_FOUND);
        }
        return repository.findActiveVariantsByProductId(productId);
    }

    private CartResponse buildCartResponse(Long cartId, List<CartItemRow> rows, List<CartWarning> extraWarnings) {
        List<CartItemResponse> items = new ArrayList<>(rows.size());
        List<CartWarning> warnings = new ArrayList<>(extraWarnings);
        BigDecimal originalSubtotal = ZERO;
        BigDecimal subtotalAmount = ZERO;
        long totalItemsLong = 0;
        boolean hasUnavailable = false;

        for (CartItemRow row : rows) {
            VariantSnapshot v = row.variant();
            BigDecimal listPrice = scale(v.listPrice());
            BigDecimal salePrice = scale(v.salePrice());
            BigDecimal qty = BigDecimal.valueOf(row.quantity());
            BigDecimal lineListTotal = listPrice.multiply(qty).setScale(2, RoundingMode.HALF_UP);
            BigDecimal lineSubtotal = salePrice.multiply(qty).setScale(2, RoundingMode.HALF_UP);
            BigDecimal lineDiscount = lineListTotal.subtract(lineSubtotal).max(ZERO).setScale(2, RoundingMode.HALF_UP);

            boolean available = true;
            String statusMessage = null;
            if (!v.sellable()) {
                available = false;
                statusMessage = "Sản phẩm đã ngừng kinh doanh";
                hasUnavailable = true;
                warnings.add(new CartWarning(v.variantId(), ErrorCode.CART_ITEM_INACTIVE.name(),
                        variantLabel(v) + " đã ngừng kinh doanh", 0));
            } else if (v.stockQuantity() <= 0) {
                available = false;
                statusMessage = "Sản phẩm hiện đã hết hàng";
                hasUnavailable = true;
                warnings.add(new CartWarning(v.variantId(), ErrorCode.CART_EXCEEDS_STOCK.name(),
                        variantLabel(v) + " hiện đã hết hàng", 0));
            } else if (row.quantity() > v.stockQuantity()) {
                available = false;
                statusMessage = "Chỉ còn " + v.stockQuantity() + " sản phẩm trong kho";
                hasUnavailable = true;
                warnings.add(new CartWarning(v.variantId(), ErrorCode.CART_EXCEEDS_STOCK.name(),
                        variantLabel(v) + " chỉ còn " + v.stockQuantity() + " sản phẩm trong kho", v.stockQuantity()));
            }

            items.add(new CartItemResponse(
                    row.cartItemId(),
                    v.variantId(),
                    v.productId(),
                    v.productName(),
                    v.productSlug(),
                    v.variantName(),
                    v.sku(),
                    listPrice,
                    salePrice,
                    row.quantity(),
                    v.sellable() ? v.stockQuantity() : 0,
                    lineListTotal,
                    lineDiscount,
                    lineSubtotal,
                    v.imageUrl(),
                    available,
                    statusMessage));

            originalSubtotal = originalSubtotal.add(lineListTotal);
            subtotalAmount = subtotalAmount.add(lineSubtotal);
            totalItemsLong += row.quantity();
        }

        BigDecimal productDiscount = originalSubtotal.subtract(subtotalAmount).max(ZERO).setScale(2, RoundingMode.HALF_UP);
        int totalItems = (int) Math.min(Integer.MAX_VALUE, totalItemsLong);
        return new CartResponse(
                cartId,
                items,
                originalSubtotal.setScale(2, RoundingMode.HALF_UP),
                productDiscount,
                subtotalAmount.setScale(2, RoundingMode.HALF_UP),
                totalItems,
                hasUnavailable,
                warnings);
    }

    private VariantSnapshot requireSellableVariantLocked(long variantId) {
        VariantSnapshot variant = repository.findAndLockVariantSnapshot(variantId)
                .orElseThrow(() -> new BusinessException(ErrorCode.CATALOG_NOT_FOUND));
        if (!variant.sellable()) {
            throw new BusinessException(ErrorCode.CART_ITEM_INACTIVE);
        }
        return variant;
    }

    private static String normalizeSyncId(String syncId, boolean required) {
        if (syncId == null) {
            if (required) {
                throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                        "Thiếu mã định danh đợt đồng bộ (syncId)",
                        Map.of("field", "syncId"));
            }
            return null;
        }
        String trimmed = syncId.trim();
        if (trimmed.isEmpty() || trimmed.length() > MAX_SYNC_ID_LENGTH) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "syncId phải có từ 1 đến " + MAX_SYNC_ID_LENGTH + " ký tự",
                    Map.of("field", "syncId"));
        }
        return trimmed;
    }

    private static void ensureWithinStock(int availableStock, long desiredQty, Integer currentInCart) {
        if (availableStock <= 0) {
            Map<String, Object> metadata = stockMetadata(0, currentInCart);
            throw new BusinessException(ErrorCode.CART_EXCEEDS_STOCK,
                    "Sản phẩm hiện đã hết hàng (còn 0 sản phẩm trong kho)", metadata);
        }
        if (desiredQty > availableStock) {
            Map<String, Object> metadata = stockMetadata(availableStock, currentInCart);
            throw new BusinessException(ErrorCode.CART_EXCEEDS_STOCK,
                    "Chỉ còn " + availableStock + " sản phẩm trong kho", metadata);
        }
    }

    private static Map<String, Object> stockMetadata(int availableStock, Integer currentInCart) {
        Map<String, Object> metadata = new LinkedHashMap<>();
        metadata.put("availableStock", availableStock);
        if (currentInCart != null && currentInCart > 0) {
            metadata.put("currentInCart", currentInCart);
        }
        return metadata;
    }

    private static Map<Long, Long> mergeRequestedQuantities(List<AddCartItemRequest> items) {
        if (items == null || items.isEmpty()) {
            return Map.of();
        }
        Map<Long, Long> merged = new LinkedHashMap<>();
        for (AddCartItemRequest item : items) {
            if (item == null || item.variantId() == null || item.variantId() <= 0
                    || item.quantity() == null || item.quantity() <= 0) {
                throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Thông tin sản phẩm trong giỏ không hợp lệ", null);
            }
            merged.merge(item.variantId(), item.quantity().longValue(),
                    (a, b) -> Math.min((long) Integer.MAX_VALUE, a + b));
        }
        return merged;
    }

    private static void validateQuantity(int quantity) {
        if (quantity <= 0) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Số lượng phải lớn hơn 0", Map.of("field", "quantity"));
        }
    }

    private static CartResponse emptyCart() {
        return new CartResponse(null, List.of(), ZERO, ZERO, ZERO, 0, false, List.of());
    }

    private static BigDecimal scale(BigDecimal value) {
        return value == null ? ZERO : value.setScale(2, RoundingMode.HALF_UP);
    }

    private static String variantLabel(VariantSnapshot variant) {
        return variant.productName() + " (" + variant.variantName() + ")";
    }

    private User customer(String clerkUserId) {
        User user = accounts.loadOrProvision(clerkUserId);
        if (user.getStatus() == User.Status.LOCKED) {
            throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        }
        if (user.getRole() != User.Role.CUSTOMER) {
            throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        }
        return user;
    }
}
