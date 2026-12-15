package vn.soopishop.order;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

@Repository
public class OrderRepository {

    public record OrderRow(
            long id, long userId, Long voucherId, String orderCode, String status,
            String paymentMethod, String paymentStatus,
            String recipientName, String recipientPhone, String shippingAddress, String note,
            BigDecimal subtotal, BigDecimal voucherDiscount, BigDecimal shippingFee, BigDecimal finalTotal,
            String cancelReason, OffsetDateTime createdAt, OffsetDateTime updatedAt
    ) {}

    public record ItemRow(
            long id, long productId, long variantId, String productName, String variantName, String sku,
            BigDecimal listPrice, BigDecimal unitPrice, int quantity, BigDecimal lineSubtotal
    ) {}

    public record HistoryRow(String fromStatus, String toStatus, String changedBy, String note, OffsetDateTime changedAt) {}

    public record VariantLockRow(long productId, String productStatus, boolean active, int stockQuantity) {}

    private final JdbcTemplate jdbc;

    public OrderRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public long count(Long ownerId, String status) {
        String sql = "SELECT COUNT(*) FROM orders o";
        if (ownerId != null && status != null) {
            sql += " WHERE o.user_id = ? AND o.status = ?";
            return jdbc.queryForObject(sql, Long.class, ownerId, status);
        }
        if (ownerId != null) {
            return jdbc.queryForObject(sql + " WHERE o.user_id = ?", Long.class, ownerId);
        }
        if (status != null) {
            return jdbc.queryForObject(sql + " WHERE o.status = ?", Long.class, status);
        }
        return jdbc.queryForObject(sql, Long.class);
    }

    public List<OrderDtos.OrderSummary> findPage(Long ownerId, String status, int limit, long offset) {
        StringBuilder sql = new StringBuilder("""
                SELECT o.id, o.order_code, o.status, o.payment_method, o.payment_status,
                       o.final_total, o.created_at, o.updated_at
                FROM orders o
                """);
        if (ownerId != null && status != null) {
            sql.append(" WHERE o.user_id = ? AND o.status = ?");
            sql.append(" ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?");
            return jdbc.query(sql.toString(), (rs, rowNum) -> summary(rs),
                    ownerId, status, limit, offset);
        }
        if (ownerId != null) {
            sql.append(" WHERE o.user_id = ? ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?");
            return jdbc.query(sql.toString(), (rs, rowNum) -> summary(rs), ownerId, limit, offset);
        }
        if (status != null) {
            sql.append(" WHERE o.status = ? ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?");
            return jdbc.query(sql.toString(), (rs, rowNum) -> summary(rs), status, limit, offset);
        }
        sql.append(" ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?");
        return jdbc.query(sql.toString(), (rs, rowNum) -> summary(rs), limit, offset);
    }

    public long countAdminOrders(String status, String query) {
        List<Object> args = new ArrayList<>();
        String where = adminWhereClause(status, query, args);
        Long total = jdbc.queryForObject("SELECT COUNT(*) FROM orders o" + where, Long.class, args.toArray());
        return total == null ? 0 : total;
    }

    public List<OrderDtos.AdminOrderSummary> findAdminOrders(String status, String query, int limit, long offset) {
        List<Object> args = new ArrayList<>();
        String where = adminWhereClause(status, query, args);
        args.add(limit);
        args.add(offset);
        String sql = """
                SELECT o.id, o.order_code, o.status, o.payment_method, o.payment_status,
                       o.recipient_name, o.recipient_phone, o.final_total, o.created_at, o.updated_at
                FROM orders o
                """ + where + " ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?";
        return jdbc.query(sql, (rs, rowNum) -> new OrderDtos.AdminOrderSummary(
                rs.getLong("id"), rs.getString("order_code"),
                OrderDtos.Status.valueOf(rs.getString("status")),
                rs.getString("payment_method"), rs.getString("payment_status"),
                rs.getString("recipient_name"), rs.getString("recipient_phone"),
                rs.getBigDecimal("final_total"),
                rs.getObject("created_at", OffsetDateTime.class),
                rs.getObject("updated_at", OffsetDateTime.class)), args.toArray());
    }

    public Optional<OrderRow> findById(long orderId, Long ownerId, boolean lock) {
        String sql = """
                SELECT id, user_id, voucher_id, order_code, status, payment_method, payment_status,
                       recipient_name, recipient_phone, shipping_address, note, subtotal_amount,
                       voucher_discount, shipping_fee, final_total, cancel_reason, created_at, updated_at
                FROM orders
                WHERE id = ?
                """ + (ownerId == null ? "" : " AND user_id = ?")
                + (lock ? " FOR UPDATE" : "");
        List<OrderRow> rows = ownerId == null
                ? jdbc.query(sql, this::orderRow, orderId)
                : jdbc.query(sql, this::orderRow, orderId, ownerId);
        return rows.stream().findFirst();
    }

    public List<ItemRow> findItems(long orderId) {
        return jdbc.query("""
                SELECT id, product_id, variant_id, product_name_snapshot, variant_name_snapshot,
                       sku_snapshot, list_price_snapshot, unit_price_snapshot, quantity, line_subtotal
                FROM order_items
                WHERE order_id = ?
                ORDER BY id
                """, (rs, rowNum) -> new ItemRow(
                rs.getLong("id"), rs.getLong("product_id"), rs.getLong("variant_id"),
                rs.getString("product_name_snapshot"), rs.getString("variant_name_snapshot"),
                rs.getString("sku_snapshot"), rs.getBigDecimal("list_price_snapshot"),
                rs.getBigDecimal("unit_price_snapshot"), rs.getInt("quantity"),
                rs.getBigDecimal("line_subtotal")), orderId);
    }

    public List<HistoryRow> findHistory(long orderId) {
        return jdbc.query("""
                SELECT h.from_status, h.to_status, u.full_name AS changed_by, h.note, h.changed_at
                FROM order_status_history h
                JOIN users u ON u.id = h.changed_by
                WHERE h.order_id = ?
                ORDER BY h.changed_at, h.id
                """, (rs, rowNum) -> new HistoryRow(
                rs.getString("from_status"), rs.getString("to_status"), rs.getString("changed_by"),
                rs.getString("note"), rs.getObject("changed_at", OffsetDateTime.class)), orderId);
    }

    public void updateStatus(long orderId, String expectedStatus, String nextStatus, String cancelReason) {
        int updated = jdbc.update("""
                UPDATE orders
                SET status = ?, cancel_reason = ?, updated_at = NOW()
                WHERE id = ? AND status = ?
                """, nextStatus, cancelReason, orderId, expectedStatus);
        if (updated != 1) {
            throw new BusinessException(ErrorCode.SYS_CONCURRENCY_CONFLICT);
        }
    }

    public void addHistory(long orderId, String fromStatus, String toStatus, long actorId, String note) {
        jdbc.update("""
                INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note)
                VALUES (?, ?, ?, ?, ?)
                """, orderId, fromStatus, toStatus, actorId, note);
    }

    public int lockVariantStock(long variantId) {
        return jdbc.queryForObject(
                "SELECT stock_quantity FROM product_variants WHERE id = ? FOR UPDATE",
                Integer.class, variantId);
    }

    public VariantLockRow lockVariantAndProduct(long variantId) {
        return jdbc.queryForObject("""
                SELECT p.id AS product_id, p.status AS product_status, pv.is_active, pv.stock_quantity
                FROM product_variants pv
                JOIN products p ON p.id = pv.product_id
                WHERE pv.id = ?
                FOR UPDATE OF p, pv
                """, (rs, rowNum) -> new VariantLockRow(
                rs.getLong("product_id"), rs.getString("product_status"),
                rs.getBoolean("is_active"), rs.getInt("stock_quantity")), variantId);
    }

    public void reopenProductIfOutOfStock(long productId) {
        jdbc.update("""
                UPDATE products
                SET status = 'ACTIVE', updated_at = NOW()
                WHERE id = ? AND status = 'OUT_OF_STOCK'
                """, productId);
    }

    public void updateStock(long variantId, int quantity) {
        jdbc.update("UPDATE product_variants SET stock_quantity = ?, updated_at = NOW() WHERE id = ?",
                quantity, variantId);
    }

    public void addInventoryTransaction(long variantId, long orderId, int before, int change, int after,
                                        long actorId, String reason) {
        jdbc.update("""
                INSERT INTO inventory_transactions
                  (variant_id, order_id, transaction_type, quantity_before, quantity_change,
                   quantity_after, note, performed_by)
                VALUES (?, ?, 'ORDER_CANCEL_RESTOCK', ?, ?, ?, ?, ?)
                """, variantId, orderId, before, change, after, reason, actorId);
    }

    public void restoreVoucherUsage(long voucherId) {
        int updated = jdbc.update("""
                UPDATE vouchers
                SET used_count = used_count - 1
                WHERE id = ? AND used_count > 0
                """, voucherId);
        if (updated != 1) {
                    throw new BusinessException(ErrorCode.SYS_CONCURRENCY_CONFLICT,
                            "Không thể hoàn lượt sử dụng voucher do dữ liệu đã thay đổi", null);
        }
    }

    public void markPaidPaymentsRefunded(long orderId) {
        jdbc.update("UPDATE payments SET status = 'REFUNDED' WHERE order_id = ? AND status = 'SUCCESS'", orderId);
    }

    public void markOrderPaymentRefunded(long orderId) {
        jdbc.update("""
                UPDATE orders SET payment_status = 'REFUNDED', updated_at = NOW()
                WHERE id = ? AND payment_status = 'PAID'
                """, orderId);
    }

    public void markPendingPaymentsFailed(long orderId) {
        jdbc.update("UPDATE payments SET status = 'FAILED' WHERE order_id = ? AND status = 'PENDING'", orderId);
    }

    public void markOrderPaymentFailed(long orderId) {
        jdbc.update("""
                UPDATE orders SET payment_status = 'FAILED', updated_at = NOW()
                WHERE id = ? AND payment_status = 'UNPAID'
                """, orderId);
    }

    public void markCodPaymentCollected(long orderId) {
        jdbc.update("""
                UPDATE payments
                SET status = 'SUCCESS', paid_at = NOW()
                WHERE id = (
                    SELECT id FROM payments
                    WHERE order_id = ? AND provider = 'COD' AND status = 'PENDING'
                    ORDER BY id DESC
                    LIMIT 1
                )
                """, orderId);
        jdbc.update("""
                UPDATE orders SET payment_status = 'PAID', updated_at = NOW()
                WHERE id = ? AND payment_method = 'COD' AND payment_status = 'UNPAID'
                """, orderId);
    }

    private static String adminWhereClause(String status, String query, List<Object> args) {
        List<String> predicates = new ArrayList<>();
        if (status != null) {
            predicates.add("o.status = ?");
            args.add(status);
        }
        if (query != null && !query.isBlank()) {
            String escaped = "%" + escapeLike(query.trim()) + "%";
            predicates.add("(o.order_code ILIKE ? ESCAPE '\\' OR o.recipient_name ILIKE ? ESCAPE '\\' OR o.recipient_phone ILIKE ? ESCAPE '\\')");
            args.add(escaped);
            args.add(escaped);
            args.add(escaped);
        }
        return predicates.isEmpty() ? "" : " WHERE " + String.join(" AND ", predicates);
    }

    private static String escapeLike(String raw) {
        return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    private OrderRow orderRow(ResultSet rs, int rowNum) throws SQLException {
        return new OrderRow(
                rs.getLong("id"), rs.getLong("user_id"), rs.getObject("voucher_id", Long.class),
                rs.getString("order_code"), rs.getString("status"),
                rs.getString("payment_method"), rs.getString("payment_status"),
                rs.getString("recipient_name"), rs.getString("recipient_phone"), rs.getString("shipping_address"),
                rs.getString("note"), rs.getBigDecimal("subtotal_amount"), rs.getBigDecimal("voucher_discount"),
                rs.getBigDecimal("shipping_fee"), rs.getBigDecimal("final_total"), rs.getString("cancel_reason"),
                rs.getObject("created_at", OffsetDateTime.class), rs.getObject("updated_at", OffsetDateTime.class));
    }

    private static OrderDtos.OrderSummary summary(ResultSet rs) throws SQLException {
        return new OrderDtos.OrderSummary(rs.getLong("id"), rs.getString("order_code"),
                OrderDtos.Status.valueOf(rs.getString("status")), rs.getString("payment_method"),
                rs.getString("payment_status"), rs.getBigDecimal("final_total"),
                rs.getObject("created_at", OffsetDateTime.class), rs.getObject("updated_at", OffsetDateTime.class));
    }
}
