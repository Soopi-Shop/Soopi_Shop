package vn.soopishop.inventory;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.soopishop.inventory.InventoryDtos.InventorySkuItem;
import vn.soopishop.inventory.InventoryDtos.InventoryTransactionView;
import vn.soopishop.inventory.InventoryDtos.StockStatusFilter;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Repository
public class InventoryRepository {

    private final JdbcClient jdbc;

    public InventoryRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public record LockedVariant(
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
            BigDecimal salePrice
    ) {
    }

    public record StockSummaryCounts(long filteredCount, long lowStockCount, long outOfStockCount) {
    }

    public List<InventorySkuItem> findSkus(String query, StockStatusFilter filter, Boolean activeOnly,
                                           int page, int size) {
        Map<String, Object> params = new LinkedHashMap<>();
        String where = buildSkuWhere(query, filter, activeOnly, params);
        params.put("limit", size);
        params.put("offset", (long) page * size);

        return jdbc.sql("""
                SELECT v.id AS variant_id,
                       p.id AS product_id,
                       p.name AS product_name,
                       p.status AS product_status,
                       c.name AS category_name,
                       b.name AS brand_name,
                       v.sku,
                       v.variant_name,
                       v.stock_quantity,
                       v.low_stock_threshold,
                       v.is_active,
                       v.sale_price,
                       v.updated_at
                FROM product_variants v
                JOIN products p ON p.id = v.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                WHERE 1=1
                """ + where + """
                ORDER BY (v.stock_quantity = 0) DESC,
                         (v.stock_quantity <= v.low_stock_threshold) DESC,
                         v.stock_quantity ASC,
                         v.id ASC
                LIMIT :limit OFFSET :offset
                """)
                .params(params)
                .query((rs, i) -> mapSkuItem(rs))
                .list();
    }

    public StockSummaryCounts countSkuMetrics(String query, StockStatusFilter filter, Boolean activeOnly) {
        Map<String, Object> params = new LinkedHashMap<>();
        String baseWhere = buildSkuBaseWhere(query, activeOnly, params);
        String filterPredicate = stockFilterPredicate(filter);

        return jdbc.sql("""
                SELECT COUNT(*) FILTER (WHERE\s""" + filterPredicate + """
                )::bigint AS filtered_count,
                       COUNT(*) FILTER (WHERE v.stock_quantity <= v.low_stock_threshold)::bigint AS low_stock_count,
                       COUNT(*) FILTER (WHERE v.stock_quantity = 0)::bigint AS out_of_stock_count
                FROM product_variants v
                JOIN products p ON p.id = v.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                WHERE 1=1
                """ + baseWhere)
                .params(params)
                .query((rs, i) -> new StockSummaryCounts(
                        rs.getLong("filtered_count"),
                        rs.getLong("low_stock_count"),
                        rs.getLong("out_of_stock_count")))
                .single();
    }

    public Optional<LockedVariant> lockVariantForUpdate(long variantId) {
        return jdbc.sql("""
                SELECT v.id AS variant_id,
                       p.id AS product_id,
                       p.name AS product_name,
                       p.status AS product_status,
                       c.name AS category_name,
                       b.name AS brand_name,
                       v.sku,
                       v.variant_name,
                       v.stock_quantity,
                       v.low_stock_threshold,
                       v.is_active,
                       v.sale_price
                FROM product_variants v
                JOIN products p ON p.id = v.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                WHERE v.id = :variantId
                FOR UPDATE OF p, v
                """)
                .param("variantId", variantId)
                .query((rs, i) -> new LockedVariant(
                        rs.getLong("variant_id"),
                        rs.getLong("product_id"),
                        rs.getString("product_name"),
                        rs.getString("product_status"),
                        rs.getString("category_name"),
                        rs.getString("brand_name"),
                        rs.getString("sku"),
                        rs.getString("variant_name"),
                        rs.getInt("stock_quantity"),
                        rs.getInt("low_stock_threshold"),
                        rs.getBoolean("is_active"),
                        rs.getBigDecimal("sale_price")))
                .optional();
    }

    public Optional<InventorySkuItem> findSkuById(long variantId) {
        return jdbc.sql("""
                SELECT v.id AS variant_id,
                       p.id AS product_id,
                       p.name AS product_name,
                       p.status AS product_status,
                       c.name AS category_name,
                       b.name AS brand_name,
                       v.sku,
                       v.variant_name,
                       v.stock_quantity,
                       v.low_stock_threshold,
                       v.is_active,
                       v.sale_price,
                       v.updated_at
                FROM product_variants v
                JOIN products p ON p.id = v.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                WHERE v.id = :variantId
                """)
                .param("variantId", variantId)
                .query((rs, i) -> mapSkuItem(rs))
                .optional();
    }

    public void updateVariantStock(long variantId, int newQuantity) {
        jdbc.sql("""
                UPDATE product_variants
                SET stock_quantity = :quantity,
                    updated_at = NOW()
                WHERE id = :variantId
                """)
                .param("quantity", newQuantity)
                .param("variantId", variantId)
                .update();
    }

    public boolean reopenProductIfOutOfStock(long productId) {
        int updated = jdbc.sql("""
                UPDATE products
                SET status = 'ACTIVE',
                    updated_at = NOW()
                WHERE id = :productId
                  AND status = 'OUT_OF_STOCK'
                """)
                .param("productId", productId)
                .update();
        return updated > 0;
    }

    public boolean markProductOutOfStockIfNoActiveStock(long productId) {
        int updated = jdbc.sql("""
                UPDATE products
                SET status = 'OUT_OF_STOCK',
                    updated_at = NOW()
                WHERE id = :productId
                  AND status = 'ACTIVE'
                  AND NOT EXISTS (
                      SELECT 1
                      FROM product_variants v
                      WHERE v.product_id = :productId
                        AND v.is_active = TRUE
                        AND v.stock_quantity > 0
                  )
                """)
                .param("productId", productId)
                .update();
        return updated > 0;
    }

    public long insertTransaction(long variantId, Long orderId, String transactionType,
                                  int before, int change, int after, String note, long performedBy) {
        return jdbc.sql("""
                INSERT INTO inventory_transactions
                  (variant_id, order_id, transaction_type, quantity_before, quantity_change,
                   quantity_after, note, performed_by)
                VALUES (:variantId, :orderId, :transactionType, :before, :change, :after, :note, :performedBy)
                RETURNING id
                """)
                .param("variantId", variantId)
                .param("orderId", orderId)
                .param("transactionType", transactionType)
                .param("before", before)
                .param("change", change)
                .param("after", after)
                .param("note", note)
                .param("performedBy", performedBy)
                .query(Long.class)
                .single();
    }

    public Optional<InventoryTransactionView> findTransactionById(long txId) {
        return jdbc.sql("""
                SELECT it.id,
                       it.variant_id,
                       v.sku,
                       p.name AS product_name,
                       v.variant_name,
                       it.order_id,
                       it.transaction_type,
                       it.quantity_before,
                       it.quantity_change,
                       it.quantity_after,
                       it.note,
                       it.performed_by,
                       u.full_name AS performed_by_name,
                       u.email AS performed_by_email,
                       it.created_at
                FROM inventory_transactions it
                JOIN product_variants v ON v.id = it.variant_id
                JOIN products p ON p.id = v.product_id
                JOIN users u ON u.id = it.performed_by
                WHERE it.id = :txId
                """)
                .param("txId", txId)
                .query((rs, i) -> mapTransaction(rs))
                .optional();
    }

    public List<InventoryTransactionView> findTransactions(Long variantId, String query, String transactionType,
                                                           int page, int size) {
        Map<String, Object> params = new LinkedHashMap<>();
        String where = buildTxWhere(variantId, query, transactionType, params);
        params.put("limit", size);
        params.put("offset", (long) page * size);

        return jdbc.sql("""
                SELECT it.id,
                       it.variant_id,
                       v.sku,
                       p.name AS product_name,
                       v.variant_name,
                       it.order_id,
                       it.transaction_type,
                       it.quantity_before,
                       it.quantity_change,
                       it.quantity_after,
                       it.note,
                       it.performed_by,
                       u.full_name AS performed_by_name,
                       u.email AS performed_by_email,
                       it.created_at
                FROM inventory_transactions it
                JOIN product_variants v ON v.id = it.variant_id
                JOIN products p ON p.id = v.product_id
                JOIN users u ON u.id = it.performed_by
                WHERE 1=1
                """ + where + """
                ORDER BY it.created_at DESC, it.id DESC
                LIMIT :limit OFFSET :offset
                """)
                .params(params)
                .query((rs, i) -> mapTransaction(rs))
                .list();
    }

    public long countTransactions(Long variantId, String query, String transactionType) {
        Map<String, Object> params = new LinkedHashMap<>();
        String where = buildTxWhere(variantId, query, transactionType, params);

        return jdbc.sql("""
                SELECT COUNT(*)
                FROM inventory_transactions it
                JOIN product_variants v ON v.id = it.variant_id
                JOIN products p ON p.id = v.product_id
                JOIN users u ON u.id = it.performed_by
                WHERE 1=1
                """ + where)
                .params(params)
                .query(Long.class)
                .single();
    }

    private static String buildSkuBaseWhere(String query, Boolean activeOnly,
                                            Map<String, Object> params) {
        StringBuilder sb = new StringBuilder();
        if (query != null && !query.isBlank()) {
            params.put("pattern", escapeLikePattern(query));
            sb.append("  AND (v.sku ILIKE :pattern ESCAPE '\\' OR p.name ILIKE :pattern ESCAPE '\\' OR v.variant_name ILIKE :pattern ESCAPE '\\')\n");
        }
        if (Boolean.TRUE.equals(activeOnly)) {
            sb.append("  AND v.is_active AND p.status <> 'INACTIVE' AND c.is_active AND b.is_active\n");
        }
        return sb.toString();
    }

    private static String buildSkuWhere(String query, StockStatusFilter filter, Boolean activeOnly,
                                        Map<String, Object> params) {
        StringBuilder sb = new StringBuilder(buildSkuBaseWhere(query, activeOnly, params));
        String filterPredicate = stockFilterPredicate(filter);
        if (!"TRUE".equals(filterPredicate)) {
            sb.append("  AND ").append(filterPredicate).append('\n');
        }
        return sb.toString();
    }

    private static String stockFilterPredicate(StockStatusFilter filter) {
        if (filter == null) {
            return "TRUE";
        }
        return switch (filter) {
            case LOW_STOCK -> "v.stock_quantity <= v.low_stock_threshold";
            case OUT_OF_STOCK -> "v.stock_quantity = 0";
            case IN_STOCK -> "v.stock_quantity > v.low_stock_threshold";
            case ALL -> "TRUE";
        };
    }

    private static String buildTxWhere(Long variantId, String query, String transactionType,
                                       Map<String, Object> params) {
        StringBuilder sb = new StringBuilder();
        if (variantId != null) {
            params.put("variantId", variantId);
            sb.append("  AND it.variant_id = :variantId\n");
        }
        if (query != null && !query.isBlank()) {
            params.put("pattern", escapeLikePattern(query));
            sb.append("  AND (v.sku ILIKE :pattern ESCAPE '\\' OR p.name ILIKE :pattern ESCAPE '\\' OR v.variant_name ILIKE :pattern ESCAPE '\\' OR COALESCE(it.note, '') ILIKE :pattern ESCAPE '\\')\n");
        }
        if (transactionType != null && !transactionType.isBlank()) {
            params.put("transactionType", transactionType.trim());
            sb.append("  AND it.transaction_type = :transactionType\n");
        }
        return sb.toString();
    }

    static String escapeLikePattern(String raw) {
        String escaped = raw.trim()
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_");
        return "%" + escaped + "%";
    }

    private static InventorySkuItem mapSkuItem(ResultSet rs) throws SQLException {
        int stockQuantity = rs.getInt("stock_quantity");
        int threshold = rs.getInt("low_stock_threshold");
        return new InventorySkuItem(
                rs.getLong("variant_id"),
                rs.getLong("product_id"),
                rs.getString("product_name"),
                rs.getString("product_status"),
                rs.getString("category_name"),
                rs.getString("brand_name"),
                rs.getString("sku"),
                rs.getString("variant_name"),
                stockQuantity,
                threshold,
                rs.getBoolean("is_active"),
                stockQuantity <= threshold,
                stockQuantity == 0,
                rs.getBigDecimal("sale_price"),
                rs.getObject("updated_at", OffsetDateTime.class)
        );
    }

    private static InventoryTransactionView mapTransaction(ResultSet rs) throws SQLException {
        long orderIdRaw = rs.getLong("order_id");
        Long orderId = rs.wasNull() ? null : orderIdRaw;
        return new InventoryTransactionView(
                rs.getLong("id"),
                rs.getLong("variant_id"),
                rs.getString("sku"),
                rs.getString("product_name"),
                rs.getString("variant_name"),
                orderId,
                rs.getString("transaction_type"),
                rs.getInt("quantity_before"),
                rs.getInt("quantity_change"),
                rs.getInt("quantity_after"),
                rs.getString("note"),
                rs.getLong("performed_by"),
                rs.getString("performed_by_name"),
                rs.getString("performed_by_email"),
                rs.getObject("created_at", OffsetDateTime.class)
        );
    }
}
