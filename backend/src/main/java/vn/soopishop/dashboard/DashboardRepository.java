package vn.soopishop.dashboard;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.soopishop.dashboard.DashboardDtos.DailyRevenuePoint;
import vn.soopishop.dashboard.DashboardDtos.LowStockVariant;
import vn.soopishop.dashboard.DashboardDtos.TopSellingItem;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Read-only aggregation SQL for Admin/Staff Dashboard (BF-08, FR-OMS-04).
 *
 * <p>Revenue and best-seller aggregations strictly include only {@code orders.status = 'COMPLETED'}
 * (BR-OMS-02). Low-stock alerts cover active variants belonging to active, non-hidden catalog items.</p>
 */
@Repository
public class DashboardRepository {

    public static final int MAX_REVENUE_DAYS = 60;

    public record RevenueTotals(BigDecimal totalRevenue, long completedOrders) {}

    private final JdbcClient jdbc;

    public DashboardRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Realized revenue strictly from COMPLETED orders (BR-OMS-02). */
    public RevenueTotals completedRevenueTotals(OffsetDateTime fromInclusive, OffsetDateTime toExclusive) {
        Map<String, Object> params = new HashMap<>();
        String dateFilter = dateRangeClause("o.created_at", fromInclusive, toExclusive, params);
        String sql = """
                SELECT COALESCE(SUM(o.final_total), 0) AS total_revenue,
                       COUNT(*) AS completed_orders
                FROM orders o
                WHERE o.status = 'COMPLETED'
                """ + dateFilter;
        return jdbc.sql(sql).params(params).query((rs, i) -> new RevenueTotals(
                rs.getBigDecimal("total_revenue"),
                rs.getLong("completed_orders"))).single();
    }

    /** Counts orders grouped by status within the optional date window. */
    public Map<String, Long> orderCountsByStatus(OffsetDateTime fromInclusive, OffsetDateTime toExclusive) {
        Map<String, Object> params = new HashMap<>();
        String dateFilter = dateRangeClause("o.created_at", fromInclusive, toExclusive, params);
        String sql = """
                SELECT o.status, COUNT(*) AS order_count
                FROM orders o
                WHERE 1 = 1
                """ + dateFilter + """
                GROUP BY o.status
                """;
        Map<String, Long> counts = new LinkedHashMap<>();
        jdbc.sql(sql).params(params).query((rs, i) -> {
            counts.put(rs.getString("status"), rs.getLong("order_count"));
            return null;
        }).list();
        return counts;
    }

    /** Daily realized revenue trend from COMPLETED orders (UTC calendar dates, capped at most recent 60 active days). */
    public List<DailyRevenuePoint> completedRevenueByDate(OffsetDateTime fromInclusive, OffsetDateTime toExclusive) {
        Map<String, Object> params = new HashMap<>();
        String dateFilter = dateRangeClause("o.created_at", fromInclusive, toExclusive, params);
        params.put("maxDays", MAX_REVENUE_DAYS);
        String sql = """
                SELECT day, revenue, completed_orders
                FROM (
                    SELECT (o.created_at AT TIME ZONE 'UTC')::date AS day,
                           COALESCE(SUM(o.final_total), 0) AS revenue,
                           COUNT(*) AS completed_orders
                    FROM orders o
                    WHERE o.status = 'COMPLETED'
                    """ + dateFilter + """
                    GROUP BY 1
                    ORDER BY 1 DESC
                    LIMIT :maxDays
                ) recent
                ORDER BY day ASC
                """;
        return jdbc.sql(sql).params(params).query((rs, i) -> new DailyRevenuePoint(
                rs.getObject("day", LocalDate.class),
                rs.getBigDecimal("revenue"),
                rs.getLong("completed_orders"))).list();
    }

    /** Top-selling SKUs strictly from COMPLETED orders (BR-OMS-02). */
    public List<TopSellingItem> topSellingProducts(OffsetDateTime fromInclusive, OffsetDateTime toExclusive, int limit) {
        Map<String, Object> params = new HashMap<>();
        String dateFilter = dateRangeClause("o.created_at", fromInclusive, toExclusive, params);
        params.put("limit", limit);
        String sql = """
                SELECT oi.product_id,
                       oi.variant_id,
                       p.name AS product_name,
                       v.variant_name,
                       v.sku,
                       SUM(oi.quantity) AS total_quantity_sold,
                       COALESCE(SUM(oi.line_subtotal), 0) AS total_revenue,
                       v.stock_quantity AS current_stock
                FROM order_items oi
                JOIN orders o ON o.id = oi.order_id
                JOIN products p ON p.id = oi.product_id
                JOIN product_variants v ON v.id = oi.variant_id
                WHERE o.status = 'COMPLETED'
                """ + dateFilter + """
                GROUP BY oi.product_id, oi.variant_id, p.name, v.variant_name, v.sku, v.stock_quantity
                ORDER BY total_quantity_sold DESC, total_revenue DESC, oi.variant_id ASC
                LIMIT :limit
                """;
        return jdbc.sql(sql).params(params).query((rs, i) -> new TopSellingItem(
                rs.getLong("product_id"),
                rs.getLong("variant_id"),
                rs.getString("product_name"),
                rs.getString("variant_name"),
                rs.getString("sku"),
                rs.getLong("total_quantity_sold"),
                rs.getBigDecimal("total_revenue"),
                rs.getInt("current_stock"))).list();
    }

    public long countLowStockVariants() {
        return jdbc.sql("""
                SELECT COUNT(*)
                FROM product_variants v
                JOIN products p ON p.id = v.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                WHERE v.is_active
                  AND p.status <> 'INACTIVE'
                  AND c.is_active
                  AND b.is_active
                  AND v.stock_quantity <= v.low_stock_threshold
                """).query(Long.class).single();
    }

    public List<LowStockVariant> findLowStockVariants(int limit) {
        return jdbc.sql("""
                SELECT v.id AS variant_id,
                       p.id AS product_id,
                       p.name AS product_name,
                       v.variant_name,
                       v.sku,
                       v.stock_quantity,
                       v.low_stock_threshold,
                       v.sale_price
                FROM product_variants v
                JOIN products p ON p.id = v.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                WHERE v.is_active
                  AND p.status <> 'INACTIVE'
                  AND c.is_active
                  AND b.is_active
                  AND v.stock_quantity <= v.low_stock_threshold
                ORDER BY v.stock_quantity ASC, (v.low_stock_threshold - v.stock_quantity) DESC, v.id ASC
                LIMIT :limit
                """)
                .param("limit", limit)
                .query((rs, i) -> new LowStockVariant(
                        rs.getLong("variant_id"),
                        rs.getLong("product_id"),
                        rs.getString("product_name"),
                        rs.getString("variant_name"),
                        rs.getString("sku"),
                        rs.getInt("stock_quantity"),
                        rs.getInt("low_stock_threshold"),
                        rs.getBigDecimal("sale_price")))
                .list();
    }

    private static String dateRangeClause(String column, OffsetDateTime fromInclusive, OffsetDateTime toExclusive,
                                          Map<String, Object> params) {
        StringBuilder clause = new StringBuilder();
        if (fromInclusive != null) {
            clause.append("  AND ").append(column).append(" >= :fromInclusive\n");
            params.put("fromInclusive", fromInclusive);
        }
        if (toExclusive != null) {
            clause.append("  AND ").append(column).append(" < :toExclusive\n");
            params.put("toExclusive", toExclusive);
        }
        return clause.toString();
    }
}
