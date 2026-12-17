package vn.soopishop.order;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.soopishop.common.BusinessException;
import vn.soopishop.order.OrderDtos.AdminOrderPage;
import vn.soopishop.order.OrderDtos.OrderDetail;
import vn.soopishop.order.OrderDtos.Status;
import vn.soopishop.payment.PaymentProperties;
import vn.soopishop.payment.PaymentRepository;
import vn.soopishop.payment.PaymentService;
import vn.soopishop.payment.VnPayGateway;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Exercises order lifecycle state machine, restock, voucher restore, and payment status sync on PostgreSQL 16. */
@Testcontainers(disabledWithoutDocker = true)
class OrderPostgresTest {

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;

    private JdbcTemplate jdbc;
    private UserAccountService accounts;
    private OrderService service;
    private TransactionTemplate transactions;
    private long customerId;
    private long staffId;
    private long productId;
    private long variantId;
    private long voucherId;

    @BeforeAll
    static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }

    @BeforeEach
    void seed() {
        jdbc = new JdbcTemplate(source);
        jdbc.execute("TRUNCATE users, categories, brands RESTART IDENTITY CASCADE");
        accounts = mock(UserAccountService.class);
        OrderRepository orderRepository = new OrderRepository(jdbc);
        MockEnvironment env = new MockEnvironment();
        env.setActiveProfiles("dev");
        PaymentProperties paymentProps = new PaymentProperties(true, "http://localhost:5173/payment/result",
                new PaymentProperties.VnPay(false, "", "", "", "", "", 15));
        PaymentService paymentService = new PaymentService(orderRepository, new PaymentRepository(jdbc),
                accounts, paymentProps, new VnPayGateway(paymentProps), new ObjectMapper(), env);
        service = new OrderService(orderRepository, accounts, paymentService);
        transactions = new TransactionTemplate(new DataSourceTransactionManager(source));

        customerId = insertUser("clerk-customer-1", "Nguyen Van A", "customer1@example.com", "CUSTOMER");
        staffId = insertUser("clerk-staff-1", "Tran Staff", "staff1@example.com", "STAFF");
        when(accounts.loadOrProvision("clerk-customer-1")).thenReturn(actor(customerId, User.Role.CUSTOMER));
        when(accounts.loadOrProvision("clerk-staff-1")).thenReturn(actor(staffId, User.Role.STAFF));

        long brandId = jdbc.queryForObject("INSERT INTO brands (name, slug) VALUES ('AMD', 'amd') RETURNING id", Long.class);
        long categoryId = jdbc.queryForObject("INSERT INTO categories (name, slug) VALUES ('CPU', 'cpu') RETURNING id", Long.class);
        productId = jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug, status)
                VALUES (?, ?, 'Ryzen 7', 'ryzen-7', 'OUT_OF_STOCK') RETURNING id
                """, Long.class, categoryId, brandId);
        variantId = jdbc.queryForObject("""
                INSERT INTO product_variants (product_id, sku, variant_name, list_price, sale_price, stock_quantity)
                VALUES (?, 'SKU-R7', 'Box', 7000000, 6500000, 0) RETURNING id
                """, Long.class, productId);
        voucherId = jdbc.queryForObject("""
                INSERT INTO vouchers
                  (code, name, discount_type, discount_value, min_order_value, usage_limit, used_count, start_at, end_at)
                VALUES ('SAVE10', 'Save 10%', 'PERCENT', 10, 100000, 10, 1, NOW() - INTERVAL '1 day', NOW() + INTERVAL '1 day')
                RETURNING id
                """, Long.class);
    }

    @Test
    void customerCancelUnpaidOrderRestocksReopensProductRestoresVoucherAndMarksPaymentFailed() {
        long orderId = createOrder("ORD-UNPAID-1", "PENDING", "COD", "UNPAID", voucherId, 2);
        jdbc.update("INSERT INTO payments (order_id, provider, amount, status) VALUES (?, 'COD', 13000000, 'PENDING')", orderId);

        OrderDetail cancelled = transactions.execute(status ->
                service.cancelCustomerOrder("clerk-customer-1", orderId, "Đặt nhầm biến thể"));

        assertEquals(Status.CANCELLED, cancelled.status());
        assertEquals("FAILED", cancelled.paymentStatus());
        assertEquals(2, jdbc.queryForObject(
                "SELECT stock_quantity FROM product_variants WHERE id = ?", Integer.class, variantId));
        assertEquals("ACTIVE", jdbc.queryForObject(
                "SELECT status FROM products WHERE id = ?", String.class, productId));
        assertEquals(0, jdbc.queryForObject(
                "SELECT used_count FROM vouchers WHERE id = ?", Integer.class, voucherId));
        assertEquals("FAILED", jdbc.queryForObject(
                "SELECT status FROM payments WHERE order_id = ?", String.class, orderId));
        assertEquals(1, jdbc.queryForObject("""
                SELECT COUNT(*) FROM inventory_transactions
                WHERE order_id = ? AND transaction_type = 'ORDER_CANCEL_RESTOCK' AND quantity_change = 2
                """, Integer.class, orderId));
    }

    @Test
    void staffLifecycleTransitionsAndPaidCancellationRefundsAtomically() {
        long codOrderId = createOrder("ORD-COD-1", "PENDING", "COD", "UNPAID", null, 1);
        jdbc.update("INSERT INTO payments (order_id, provider, amount, status) VALUES (?, 'COD', 6500000, 'PENDING')", codOrderId);

        transactions.executeWithoutResult(status -> {
            service.transition("clerk-staff-1", codOrderId, Status.CONFIRMED, "Xác nhận");
            BusinessException customerCancelBlocked = assertThrows(BusinessException.class,
                    () -> service.cancelCustomerOrder("clerk-customer-1", codOrderId, "Đổi ý"));
            assertEquals("ORDER_CANCELLATION_NOT_ALLOWED", customerCancelBlocked.code().name());

            BusinessException skipBlocked = assertThrows(BusinessException.class,
                    () -> service.transition("clerk-staff-1", codOrderId, Status.SHIPPING, "Skip"));
            assertEquals("ORDER_INVALID_TRANSITION", skipBlocked.code().name());

            service.transition("clerk-staff-1", codOrderId, Status.PROCESSING, "Đóng gói");
            service.transition("clerk-staff-1", codOrderId, Status.SHIPPING, "Giao hàng");
            service.transition("clerk-staff-1", codOrderId, Status.COMPLETED, "Hoàn tất");

            BusinessException terminalBlocked = assertThrows(BusinessException.class,
                    () -> service.transition("clerk-staff-1", codOrderId, Status.CANCELLED, "Hủy sau hoàn tất"));
            assertEquals("ORDER_INVALID_TRANSITION", terminalBlocked.code().name());
        });

        assertEquals("PAID", jdbc.queryForObject(
                "SELECT payment_status FROM orders WHERE id = ?", String.class, codOrderId));
        assertEquals("SUCCESS", jdbc.queryForObject(
                "SELECT status FROM payments WHERE order_id = ?", String.class, codOrderId));

        // Paid Sandbox order cancelled by Staff -> PAID -> REFUNDED
        long paidOrderId = createOrder("ORD-PAID-1", "CONFIRMED", "SANDBOX", "PAID", null, 1);
        jdbc.update("INSERT INTO payments (order_id, provider, amount, status) VALUES (?, 'VNPAY_SANDBOX', 6500000, 'SUCCESS')", paidOrderId);
        OrderDetail refunded = transactions.execute(status ->
                service.transition("clerk-staff-1", paidOrderId, Status.CANCELLED, "Hết hàng kiểm kê"));
        assertEquals("REFUNDED", refunded.paymentStatus());
        assertEquals("REFUNDED", jdbc.queryForObject(
                "SELECT status FROM payments WHERE order_id = ?", String.class, paidOrderId));

        // Admin search & status filter
        AdminOrderPage completedPage = service.adminOrders("clerk-staff-1", "COMPLETED", "ORD-COD", 0, 20);
        assertEquals(1, completedPage.totalElements());
        assertEquals("ORD-COD-1", completedPage.items().getFirst().orderCode());
    }

    @Test
    void adminSearchEscapesIlikeWildcardsAndInactiveProductOrVariantIsNotReopenedOnCancel() {
        long underscoreOrder = createOrder("ORD_SPECIAL_100%", "PENDING", "COD", "UNPAID", null, 1);
        createOrder("ORDXSPECIALX1000", "PENDING", "COD", "UNPAID", null, 1);
        AdminOrderPage matched = service.adminOrders("clerk-staff-1", null, "_SPECIAL_100%", 0, 20);
        assertEquals(1, matched.totalElements());
        assertEquals("ORD_SPECIAL_100%", matched.items().getFirst().orderCode());

        // Inactive product must stay INACTIVE even when restocked
        jdbc.update("UPDATE products SET status = 'INACTIVE' WHERE id = ?", productId);
        transactions.executeWithoutResult(status ->
                service.cancelCustomerOrder("clerk-customer-1", underscoreOrder, "Hủy đơn test inactive"));
        assertEquals("INACTIVE", jdbc.queryForObject(
                "SELECT status FROM products WHERE id = ?", String.class, productId));

        // Out-of-stock product with inactive variant must stay OUT_OF_STOCK when cancelled
        long inactiveVariantOrder = createOrder("ORD-INACTIVE-VAR", "PENDING", "COD", "UNPAID", null, 1);
        jdbc.update("UPDATE products SET status = 'OUT_OF_STOCK' WHERE id = ?", productId);
        jdbc.update("UPDATE product_variants SET is_active = FALSE WHERE id = ?", variantId);
        transactions.executeWithoutResult(status ->
                service.cancelCustomerOrder("clerk-customer-1", inactiveVariantOrder, "Hủy đơn biến thể tắt"));
        assertEquals("OUT_OF_STOCK", jdbc.queryForObject(
                "SELECT status FROM products WHERE id = ?", String.class, productId));
    }

    private long createOrder(String code, String status, String paymentMethod, String paymentStatus,
                             Long voucher, int quantity) {
        BigDecimal total = new BigDecimal("6500000.00").multiply(BigDecimal.valueOf(quantity));
        long id = jdbc.queryForObject("""
                INSERT INTO orders
                  (order_code, user_id, voucher_id, status, payment_method, payment_status,
                   recipient_name, recipient_phone, shipping_address, subtotal_amount,
                   voucher_discount, shipping_fee, final_total)
                VALUES (?, ?, ?, ?, ?, ?, 'Nguyen Van A', '0900000000', '1 Street', ?, 0, 0, ?)
                RETURNING id
                """, Long.class, code, customerId, voucher, status, paymentMethod, paymentStatus, total, total);
        jdbc.update("""
                INSERT INTO order_items
                  (order_id, product_id, variant_id, product_name_snapshot, variant_name_snapshot,
                   sku_snapshot, list_price_snapshot, unit_price_snapshot, quantity, line_subtotal)
                VALUES (?, ?, ?, 'Ryzen 7', 'Box', 'SKU-R7', 7000000, 6500000, ?, ?)
                """, id, productId, variantId, quantity, total);
        jdbc.update("""
                INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note)
                VALUES (?, NULL, ?, ?, 'Khởi tạo')
                """, id, status, customerId);
        return id;
    }

    private long insertUser(String clerkId, String fullName, String email, String role) {
        return jdbc.queryForObject("""
                INSERT INTO users (clerk_user_id, full_name, email, role)
                VALUES (?, ?, ?, ?) RETURNING id
                """, Long.class, clerkId, fullName, email, role);
    }

    private static User actor(long id, User.Role role) {
        User user = new User();
        user.setId(id);
        user.setRole(role);
        user.setStatus(User.Status.ACTIVE);
        return user;
    }
}
