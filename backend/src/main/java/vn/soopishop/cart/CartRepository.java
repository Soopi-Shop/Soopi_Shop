package vn.soopishop.cart;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static vn.soopishop.cart.CartDtos.CartWarning;
import static vn.soopishop.cart.CartDtos.ProductVariantOption;

/** SQL persistence for customer carts and live variant stock/price lookups (BF-03, N1-34). */
@Repository
public class CartRepository {

    public record VariantSnapshot(
            long variantId,
            long productId,
            String productName,
            String productSlug,
            String productStatus,
            boolean categoryActive,
            boolean brandActive,
            String variantName,
            String sku,
            BigDecimal listPrice,
            BigDecimal salePrice,
            int stockQuantity,
            boolean variantActive,
            String imageUrl) {

        public boolean sellable() {
            return variantActive && categoryActive && brandActive && !"INACTIVE".equals(productStatus);
        }
    }

    public record CartItemRow(
            long cartItemId,
            long cartId,
            int quantity,
            VariantSnapshot variant) {}

    private static final String IMAGE_SUBQUERY = """
            (SELECT i.image_url FROM product_images i
              WHERE i.product_id = p.id
              ORDER BY CASE WHEN i.variant_id = v.id THEN 0 WHEN i.variant_id IS NULL THEN 1 ELSE 2 END,
                       i.is_primary DESC, i.sort_order, i.id
              LIMIT 1) AS image_url
            """;

    private static final RowMapper<VariantSnapshot> VARIANT_MAPPER = (rs, i) -> new VariantSnapshot(
            rs.getLong("variant_id"),
            rs.getLong("product_id"),
            rs.getString("product_name"),
            rs.getString("product_slug"),
            rs.getString("product_status"),
            rs.getBoolean("category_active"),
            rs.getBoolean("brand_active"),
            rs.getString("variant_name"),
            rs.getString("sku"),
            rs.getBigDecimal("list_price"),
            rs.getBigDecimal("sale_price"),
            rs.getInt("stock_quantity"),
            rs.getBoolean("variant_active"),
            rs.getString("image_url"));

    private static final RowMapper<CartItemRow> CART_ITEM_MAPPER = (rs, i) -> new CartItemRow(
            rs.getLong("cart_item_id"),
            rs.getLong("cart_id"),
            rs.getInt("quantity"),
            VARIANT_MAPPER.mapRow(rs, i));

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final TypeReference<List<CartWarning>> WARNING_LIST_TYPE = new TypeReference<>() {};

    private final JdbcClient jdbc;

    public CartRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Long> findCartIdByUserId(long userId) {
        return jdbc.sql("SELECT id FROM carts WHERE user_id = :userId")
                .param("userId", userId)
                .query(Long.class)
                .optional();
    }

    /** Creates or touches the user's cart atomically and locks the row for serialized item updates. */
    public long getOrCreateAndLockCart(long userId) {
        long cartId = jdbc.sql("""
                INSERT INTO carts (user_id, updated_at)
                VALUES (:userId, NOW())
                ON CONFLICT (user_id) DO UPDATE SET updated_at = NOW()
                RETURNING id
                """)
                .param("userId", userId)
                .query(Long.class)
                .single();
        return jdbc.sql("SELECT id FROM carts WHERE id = :cartId FOR UPDATE")
                .param("cartId", cartId)
                .query(Long.class)
                .single();
    }

    public Optional<Long> findAndLockCartIdByUserId(long userId) {
        return jdbc.sql("SELECT id FROM carts WHERE user_id = :userId FOR UPDATE")
                .param("userId", userId)
                .query(Long.class)
                .optional();
    }

    public void touchCart(long cartId) {
        jdbc.sql("UPDATE carts SET updated_at = NOW() WHERE id = :cartId")
                .param("cartId", cartId)
                .update();
    }

    public List<CartItemRow> findItemsByCartId(long cartId) {
        return jdbc.sql("""
                SELECT ci.id AS cart_item_id, ci.cart_id, ci.quantity,
                       v.id AS variant_id, p.id AS product_id, p.name AS product_name, p.slug AS product_slug,
                       p.status AS product_status, c.is_active AS category_active, b.is_active AS brand_active,
                       v.variant_name, v.sku, v.list_price, v.sale_price, v.stock_quantity,
                       v.is_active AS variant_active,
                       """ + IMAGE_SUBQUERY + """
                FROM cart_items ci
                JOIN product_variants v ON v.id = ci.variant_id
                JOIN products p ON p.id = v.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                WHERE ci.cart_id = :cartId
                ORDER BY ci.added_at ASC, ci.id ASC
                """)
                .param("cartId", cartId)
                .query(CART_ITEM_MAPPER)
                .list();
    }

    public Optional<CartItemRow> findItemForUserLockingVariant(long cartItemId, long userId) {
        return jdbc.sql("""
                SELECT ci.id AS cart_item_id, ci.cart_id, ci.quantity,
                       v.id AS variant_id, p.id AS product_id, p.name AS product_name, p.slug AS product_slug,
                       p.status AS product_status, c.is_active AS category_active, b.is_active AS brand_active,
                       v.variant_name, v.sku, v.list_price, v.sale_price, v.stock_quantity,
                       v.is_active AS variant_active,
                       """ + IMAGE_SUBQUERY + """
                FROM cart_items ci
                JOIN carts ct ON ct.id = ci.cart_id
                JOIN product_variants v ON v.id = ci.variant_id
                JOIN products p ON p.id = v.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                WHERE ci.id = :cartItemId AND ct.user_id = :userId
                FOR SHARE OF v
                """)
                .param("cartItemId", cartItemId)
                .param("userId", userId)
                .query(CART_ITEM_MAPPER)
                .optional();
    }

    /**
     * Atomically records a sync batch identifier inside the current cart transaction.
     *
     * @return {@code true} if newly recorded; {@code false} if this syncId was already applied to the cart.
     */
    public boolean recordSyncBatch(long cartId, String syncId) {
        int inserted = jdbc.sql("""
                INSERT INTO cart_sync_batches (cart_id, sync_id)
                VALUES (:cartId, :syncId)
                ON CONFLICT (cart_id, sync_id) DO NOTHING
                """)
                .param("cartId", cartId)
                .param("syncId", syncId)
                .update();
        return inserted == 1;
    }

    /** Persists the sync warnings produced by a newly applied sync batch inside the same transaction. */
    public void saveSyncBatchWarnings(long cartId, String syncId, List<CartWarning> warnings) {
        String payload;
        try {
            payload = JSON.writeValueAsString(warnings == null ? List.of() : warnings);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Không thể tuần tự hóa cảnh báo đồng bộ giỏ hàng", ex);
        }
        jdbc.sql("""
                UPDATE cart_sync_batches
                SET warnings_json = CAST(:warningsJson AS jsonb)
                WHERE cart_id = :cartId AND sync_id = :syncId
                """)
                .param("cartId", cartId)
                .param("syncId", syncId)
                .param("warningsJson", payload)
                .update();
    }

    /** Loads the persisted warnings for an already-applied sync batch so retries return full feedback. */
    public List<CartWarning> findSyncBatchWarnings(long cartId, String syncId) {
        return jdbc.sql("""
                SELECT warnings_json::text
                FROM cart_sync_batches
                WHERE cart_id = :cartId AND sync_id = :syncId
                """)
                .param("cartId", cartId)
                .param("syncId", syncId)
                .query(String.class)
                .optional()
                .map(raw -> {
                    if (raw == null || raw.isBlank()) {
                        return List.<CartWarning>of();
                    }
                    try {
                        List<CartWarning> parsed = JSON.readValue(raw, WARNING_LIST_TYPE);
                        return parsed == null ? List.<CartWarning>of() : parsed;
                    } catch (JsonProcessingException ex) {
                        throw new IllegalStateException("Không thể đọc cảnh báo đồng bộ giỏ hàng đã lưu", ex);
                    }
                })
                .orElse(List.of());
    }

    public Optional<Integer> findQuantityInCart(long cartId, long variantId) {
        return jdbc.sql("SELECT quantity FROM cart_items WHERE cart_id = :cartId AND variant_id = :variantId")
                .param("cartId", cartId)
                .param("variantId", variantId)
                .query(Integer.class)
                .optional();
    }

    public int countItemsInCart(long cartId) {
        return jdbc.sql("SELECT COUNT(*) FROM cart_items WHERE cart_id = :cartId")
                .param("cartId", cartId)
                .query(Integer.class)
                .single();
    }

    public Map<Long, Integer> findQuantitiesByCartId(long cartId) {
        Map<Long, Integer> result = new LinkedHashMap<>();
        jdbc.sql("SELECT variant_id, quantity FROM cart_items WHERE cart_id = :cartId")
                .param("cartId", cartId)
                .query((rs, i) -> {
                    result.put(rs.getLong("variant_id"), rs.getInt("quantity"));
                    return null;
                }).list();
        return result;
    }

    public void upsertItem(long cartId, long variantId, int quantity) {
        jdbc.sql("""
                INSERT INTO cart_items (cart_id, variant_id, quantity, added_at)
                VALUES (:cartId, :variantId, :quantity, NOW())
                ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = EXCLUDED.quantity
                """)
                .param("cartId", cartId)
                .param("variantId", variantId)
                .param("quantity", quantity)
                .update();
    }

    public int updateItemQuantity(long cartItemId, long cartId, int quantity) {
        return jdbc.sql("UPDATE cart_items SET quantity = :quantity WHERE id = :cartItemId AND cart_id = :cartId")
                .param("cartItemId", cartItemId)
                .param("cartId", cartId)
                .param("quantity", quantity)
                .update();
    }

    public int deleteItem(long cartItemId, long cartId) {
        return jdbc.sql("DELETE FROM cart_items WHERE id = :cartItemId AND cart_id = :cartId")
                .param("cartItemId", cartItemId)
                .param("cartId", cartId)
                .update();
    }

    /**
     * Reads and locks the {@code product_variants} row ({@code FOR SHARE OF v}) so stock decisions
     * serialize consistently with concurrent stock updates ({@code UPDATE} / {@code FOR UPDATE}).
     */
    public Optional<VariantSnapshot> findAndLockVariantSnapshot(long variantId) {
        return jdbc.sql("""
                SELECT v.id AS variant_id, p.id AS product_id, p.name AS product_name, p.slug AS product_slug,
                       p.status AS product_status, c.is_active AS category_active, b.is_active AS brand_active,
                       v.variant_name, v.sku, v.list_price, v.sale_price, v.stock_quantity,
                       v.is_active AS variant_active,
                       """ + IMAGE_SUBQUERY + """
                FROM product_variants v
                JOIN products p ON p.id = v.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                WHERE v.id = :variantId
                FOR SHARE OF v
                """)
                .param("variantId", variantId)
                .query(VARIANT_MAPPER)
                .optional();
    }

    /**
     * Reads and locks all referenced {@code product_variants} rows in ascending {@code id} order
     * ({@code FOR SHARE OF v}) to coordinate with stock updates while preventing deadlocks.
     */
    public Map<Long, VariantSnapshot> findAndLockVariantSnapshotsByIds(Collection<Long> variantIds) {
        return queryVariantSnapshotsByIds(variantIds, true);
    }

    public Map<Long, VariantSnapshot> findVariantSnapshotsByIds(Collection<Long> variantIds) {
        return queryVariantSnapshotsByIds(variantIds, false);
    }

    private Map<Long, VariantSnapshot> queryVariantSnapshotsByIds(Collection<Long> variantIds, boolean lockShare) {
        if (variantIds == null || variantIds.isEmpty()) {
            return Map.of();
        }
        String sql = """
                SELECT v.id AS variant_id, p.id AS product_id, p.name AS product_name, p.slug AS product_slug,
                       p.status AS product_status, c.is_active AS category_active, b.is_active AS brand_active,
                       v.variant_name, v.sku, v.list_price, v.sale_price, v.stock_quantity,
                       v.is_active AS variant_active,
                       """ + IMAGE_SUBQUERY + """
                FROM product_variants v
                JOIN products p ON p.id = v.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                WHERE v.id IN (:variantIds)
                """ + (lockShare ? "ORDER BY v.id ASC\nFOR SHARE OF v\n" : "");
        List<VariantSnapshot> rows = jdbc.sql(sql)
                .param("variantIds", List.copyOf(variantIds))
                .query(VARIANT_MAPPER)
                .list();
        Map<Long, VariantSnapshot> byId = new LinkedHashMap<>();
        for (VariantSnapshot row : rows) {
            byId.put(row.variantId(), row);
        }
        return byId;
    }

    public boolean productIsPubliclyVisible(long productId) {
        return jdbc.sql("""
                SELECT EXISTS (
                    SELECT 1 FROM products p
                    JOIN categories c ON c.id = p.category_id
                    JOIN brands b ON b.id = p.brand_id
                    WHERE p.id = :productId
                      AND p.status <> 'INACTIVE'
                      AND c.is_active
                      AND b.is_active
                      AND EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active)
                )
                """)
                .param("productId", productId)
                .query(Boolean.class)
                .single();
    }

    public List<ProductVariantOption> findActiveVariantsByProductId(long productId) {
        return jdbc.sql("""
                SELECT v.id, p.id AS product_id, p.name AS product_name, p.slug AS product_slug,
                       v.sku, v.variant_name, v.list_price, v.sale_price, v.stock_quantity,
                       """ + IMAGE_SUBQUERY + """
                FROM product_variants v
                JOIN products p ON p.id = v.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                WHERE p.id = :productId
                  AND p.status <> 'INACTIVE'
                  AND c.is_active
                  AND b.is_active
                  AND v.is_active
                ORDER BY (v.stock_quantity > 0) DESC, v.sale_price ASC, v.id ASC
                """)
                .param("productId", productId)
                .query((rs, i) -> new ProductVariantOption(
                        rs.getLong("id"),
                        rs.getLong("product_id"),
                        rs.getString("product_name"),
                        rs.getString("product_slug"),
                        rs.getString("sku"),
                        rs.getString("variant_name"),
                        rs.getBigDecimal("list_price"),
                        rs.getBigDecimal("sale_price"),
                        rs.getInt("stock_quantity"),
                        rs.getString("image_url")))
                .list();
    }
}
