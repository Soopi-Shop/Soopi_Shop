package vn.soopishop.order;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.voucher.VoucherRepository;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public class CheckoutRepository {

    public record CartLineRow(
            long cartId, long productId, long variantId, long categoryId,
            String productName, String variantName, String sku, String productStatus,
            boolean variantActive, int stockQuantity, int quantity,
            BigDecimal listPrice, BigDecimal salePrice
    ) {}

    public record AddressRow(
            long id, String recipientName, String recipientPhone, String province,
            String district, String ward, String streetAddress, boolean isDefault
    ) {}

    public record VoucherRow(
            long id, String code, String discountType, BigDecimal discountValue,
            BigDecimal maxDiscountAmount, BigDecimal minOrderValue, int usageLimit,
            int usedCount, int perUserLimit, Long applicableCategoryId,
            OffsetDateTime startAt, OffsetDateTime endAt, boolean active
    ) {}

    public record IdempotentOrder(long orderId, String requestHash) {}

    private final JdbcTemplate jdbc;

    public CheckoutRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<AddressRow> findAddresses(long userId) {
        return jdbc.query("""
                SELECT id, recipient_name, recipient_phone, province, district, ward,
                       street_address, is_default
                FROM user_addresses
                WHERE user_id = ?
                ORDER BY is_default DESC, id
                """, this::addressRow, userId);
    }

    public List<CartLineRow> findCartLines(long userId) {
        return jdbc.query(cartLineSql(false), this::cartLineRow, userId);
    }

    public Optional<Long> lockCustomerCart(long userId) {
        return jdbc.query("""
                SELECT id FROM carts WHERE user_id = ? FOR UPDATE
                """, (rs, rowNum) -> rs.getLong("id"), userId).stream().findFirst();
    }

    public List<CartLineRow> lockCartLines(long cartId) {
        return jdbc.query(cartLineSql(true), this::cartLineRow, cartId);
    }

    public Optional<AddressRow> findAddress(long userId, long addressId) {
        return jdbc.query("""
                SELECT id, recipient_name, recipient_phone, province, district, ward,
                       street_address, is_default
                FROM user_addresses
                WHERE id = ? AND user_id = ?
                FOR SHARE
                """, this::addressRow, addressId, userId).stream().findFirst();
    }

    public Optional<VoucherRow> lockVoucher(String code) {
        return voucher(code, true);
    }

    public Optional<VoucherRow> findVoucher(String code) {
        return voucher(code, false);
    }

    private Optional<VoucherRow> voucher(String code, boolean lock) {
        String sql = """
                SELECT id, code, discount_type, discount_value, max_discount_amount,
                       min_order_value, usage_limit, used_count, per_user_limit,
                       applicable_category_id, start_at, end_at, is_active
                FROM vouchers
                WHERE UPPER(code) = UPPER(?)
                """ + (lock ? " FOR UPDATE" : "");
        return jdbc.query(sql, this::voucherRow, code.trim()).stream().findFirst();
    }

    public List<Long> activeCategoryTree(long categoryId) {
        return JdbcClient.create(jdbc).sql(VoucherRepository.ACTIVE_CATEGORY_TREE)
                .param("id", categoryId).query(Long.class).list();
    }

    public long countCustomerVoucherOrders(long userId, long voucherId) {
        Long count = jdbc.queryForObject("""
                SELECT COUNT(*) FROM orders
                WHERE user_id = ? AND voucher_id = ? AND status <> 'CANCELLED'
                """, Long.class, userId, voucherId);
        return count == null ? 0 : count;
    }

    public Optional<IdempotentOrder> findOrderByIdempotencyKey(long userId, String idempotencyKey) {
        return jdbc.query("""
                SELECT id, idempotency_request_hash
                FROM orders
                WHERE user_id = ? AND idempotency_key = ?
                """, (rs, rowNum) -> new IdempotentOrder(
                rs.getLong("id"), rs.getString("idempotency_request_hash")),
                userId, idempotencyKey).stream().findFirst();
    }

    public long createOrder(long userId, String idempotencyKey, String requestHash,
                            Long voucherId, String paymentMethod,
                            String recipientName, String recipientPhone, String shippingAddress,
                            String note, BigDecimal subtotal, BigDecimal voucherDiscount,
                            BigDecimal shippingFee, BigDecimal finalTotal) {
        String orderCode = "ORD-" + UUID.randomUUID().toString().replace("-", "").toUpperCase();
        return jdbc.queryForObject("""
                INSERT INTO orders
                  (order_code, user_id, idempotency_key, idempotency_request_hash, voucher_id,
                   status, payment_method, payment_status,
                   recipient_name, recipient_phone, shipping_address, note, subtotal_amount,
                   voucher_discount, shipping_fee, final_total)
                VALUES (?, ?, ?, ?, ?, 'PENDING', ?, 'UNPAID', ?, ?, ?, ?, ?, ?, ?, ?)
                RETURNING id
                """, Long.class, orderCode, userId, idempotencyKey, requestHash, voucherId, paymentMethod,
                recipientName, recipientPhone, shippingAddress, note, subtotal,
                voucherDiscount, shippingFee, finalTotal);
    }

    public void addOrderItem(long orderId, CartLineRow line, BigDecimal lineSubtotal) {
        jdbc.update("""
                INSERT INTO order_items
                  (order_id, product_id, variant_id, product_name_snapshot, variant_name_snapshot,
                   sku_snapshot, list_price_snapshot, unit_price_snapshot, quantity, line_subtotal)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, orderId, line.productId(), line.variantId(), line.productName(), line.variantName(),
                line.sku(), line.listPrice(), line.salePrice(), line.quantity(), lineSubtotal);
    }

    public boolean decrementStock(long variantId, int quantity) {
        return jdbc.update("""
                UPDATE product_variants
                SET stock_quantity = stock_quantity - ?, updated_at = NOW()
                WHERE id = ? AND stock_quantity >= ?
                """, quantity, variantId, quantity) == 1;
    }

    public void addInventoryDeduction(long variantId, long orderId, int before, int quantity,
                                      long actorId) {
        jdbc.update("""
                INSERT INTO inventory_transactions
                  (variant_id, order_id, transaction_type, quantity_before, quantity_change,
                   quantity_after, note, performed_by)
                VALUES (?, ?, 'ORDER_DEDUCT', ?, ?, ?, ?, ?)
                """, variantId, orderId, before, -quantity, before - quantity,
                "Đặt hàng " + orderId, actorId);
    }

    public boolean incrementVoucherUsage(long voucherId) {
        return jdbc.update("""
                UPDATE vouchers
                SET used_count = used_count + 1
                WHERE id = ? AND is_active = TRUE AND used_count < usage_limit
                  AND start_at <= NOW() AND end_at >= NOW()
                """, voucherId) == 1;
    }

    public void addInitialOrderHistory(long orderId, long actorId) {
        jdbc.update("""
                INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note)
                VALUES (?, NULL, 'PENDING', ?, 'Đặt hàng')
                """, orderId, actorId);
    }

    public void createCodPayment(long orderId, BigDecimal amount) {
        jdbc.update("""
                INSERT INTO payments (order_id, provider, amount, status)
                VALUES (?, 'COD', ?, 'PENDING')
                """, orderId, amount);
    }

    public void clearCart(long cartId) {
        jdbc.update("DELETE FROM cart_items WHERE cart_id = ?", cartId);
    }

    private String cartLineSql(boolean lock) {
        return """
                SELECT c.id AS cart_id, p.id AS product_id, pv.id AS variant_id,
                       p.category_id, p.name AS product_name, pv.variant_name, pv.sku,
                       p.status AS product_status, pv.is_active AS variant_active,
                       pv.stock_quantity, ci.quantity, pv.list_price, pv.sale_price
                FROM carts c
                JOIN cart_items ci ON ci.cart_id = c.id
                JOIN product_variants pv ON pv.id = ci.variant_id
                JOIN products p ON p.id = pv.product_id
                WHERE %s = ?
                ORDER BY pv.id, ci.id
                """.formatted(lock ? "c.id" : "c.user_id")
                + (lock ? " FOR UPDATE OF ci, pv FOR SHARE OF p" : "");
    }

    private CartLineRow cartLineRow(ResultSet rs, int rowNum) throws SQLException {
        return new CartLineRow(
                rs.getLong("cart_id"), rs.getLong("product_id"), rs.getLong("variant_id"),
                rs.getLong("category_id"), rs.getString("product_name"), rs.getString("variant_name"),
                rs.getString("sku"), rs.getString("product_status"), rs.getBoolean("variant_active"),
                rs.getInt("stock_quantity"), rs.getInt("quantity"), rs.getBigDecimal("list_price"),
                rs.getBigDecimal("sale_price"));
    }

    private AddressRow addressRow(ResultSet rs, int rowNum) throws SQLException {
        return new AddressRow(
                rs.getLong("id"), rs.getString("recipient_name"), rs.getString("recipient_phone"),
                rs.getString("province"), rs.getString("district"), rs.getString("ward"),
                rs.getString("street_address"), rs.getBoolean("is_default"));
    }

    private VoucherRow voucherRow(ResultSet rs, int rowNum) throws SQLException {
        return new VoucherRow(
                rs.getLong("id"), rs.getString("code"), rs.getString("discount_type"),
                rs.getBigDecimal("discount_value"), rs.getBigDecimal("max_discount_amount"),
                rs.getBigDecimal("min_order_value"), rs.getInt("usage_limit"),
                rs.getInt("used_count"), rs.getInt("per_user_limit"),
                rs.getObject("applicable_category_id", Long.class),
                rs.getObject("start_at", OffsetDateTime.class), rs.getObject("end_at", OffsetDateTime.class),
                rs.getBoolean("is_active"));
    }
}
