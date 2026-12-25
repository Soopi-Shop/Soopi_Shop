package vn.soopishop.payment;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.soopishop.common.BusinessException;
import vn.soopishop.catalog.CatalogDtos.VariantInput;
import vn.soopishop.catalog.CatalogRepository;
import vn.soopishop.catalog.CatalogService;
import vn.soopishop.dashboard.DashboardRepository;
import vn.soopishop.dashboard.DashboardService;
import vn.soopishop.inventory.InventoryDtos.StockInRequest;
import vn.soopishop.inventory.InventoryRepository;
import vn.soopishop.inventory.InventoryService;
import vn.soopishop.order.CheckoutDtos.CheckoutRequest;
import vn.soopishop.order.CheckoutDtos.NewAddress;
import vn.soopishop.order.CheckoutDtos.PaymentMethod;
import vn.soopishop.order.CheckoutRepository;
import vn.soopishop.order.CheckoutService;
import vn.soopishop.order.CheckoutService.PlacedOrder;
import vn.soopishop.order.OrderDtos.Status;
import vn.soopishop.order.OrderRepository;
import vn.soopishop.order.OrderService;
import vn.soopishop.payment.PaymentDtos.CreatePaymentRequest;
import vn.soopishop.payment.PaymentDtos.PaymentAttemptResponse;
import vn.soopishop.payment.PaymentDtos.Provider;
import vn.soopishop.payment.PaymentDtos.Result;
import vn.soopishop.payment.PaymentDtos.VnPayIpnResponse;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Exercises VNPay IPN idempotency, Mock fallback, and COD switching on PostgreSQL 16. */
@Testcontainers(disabledWithoutDocker = true)
class PaymentPostgresTest {

    private static final String HASH_SECRET = "pg-test-secret";

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;

    private JdbcTemplate jdbc;
    private UserAccountService accounts;
    private TransactionTemplate transactions;
    private long userId;
    private long staffId;
    private long productId;
    private long variantId;
    private long cartId;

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
        transactions = new TransactionTemplate(new DataSourceTransactionManager(source));

        userId = insertUser("clerk-customer-1", "customer1@example.com", "CUSTOMER");
        staffId = insertUser("clerk-staff-1", "staff1@example.com", "STAFF");
        when(accounts.loadOrProvision("clerk-customer-1")).thenReturn(actor(userId, User.Role.CUSTOMER));
        when(accounts.loadOrProvision("clerk-staff-1")).thenReturn(actor(staffId, User.Role.STAFF));

        long brandId = jdbc.queryForObject("INSERT INTO brands (name, slug) VALUES ('Brand', 'brand') RETURNING id", Long.class);
        long categoryId = jdbc.queryForObject("INSERT INTO categories (name, slug) VALUES ('CPU', 'cpu') RETURNING id", Long.class);
        productId = jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug) VALUES (?, ?, 'Ryzen', 'ryzen') RETURNING id
                """, Long.class, categoryId, brandId);
        variantId = jdbc.queryForObject("""
                INSERT INTO product_variants (product_id, sku, variant_name, list_price, sale_price)
                VALUES (?, 'SKU-R5', 'Box', 120000, 100000) RETURNING id
                """, Long.class, productId);
        InventoryService inventory = new InventoryService(
                new InventoryRepository(JdbcClient.create(jdbc)), accounts);
        transactions.executeWithoutResult(status ->
                inventory.stockIn("clerk-staff-1", new StockInRequest(variantId, 5, "Opening stock")));
        cartId = jdbc.queryForObject("INSERT INTO carts (user_id) VALUES (?) RETURNING id", Long.class, userId);
        fillCart();
    }

    private void fillCart() {
        jdbc.update("INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES (?, ?, 2)", cartId, variantId);
    }

    private PlacedOrder checkout(PaymentService payments, PaymentMethod method, String voucherCode, String key) {
        CheckoutService checkout = new CheckoutService(new CheckoutRepository(jdbc), accounts, payments);
        CheckoutRequest request = new CheckoutRequest(null,
                new NewAddress("Customer", "0900000000", "HCM", "Q1", "P1", "1 Street"), method, voucherCode, null);
        return transactions.execute(status ->
                checkout.placeOrder("clerk-customer-1", request, key, "a".repeat(64), "127.0.0.1"));
    }

    @Test
    void vnpayIpnSuccessUpdatesPaymentAndOrderIdempotently() {
        long orderId = checkout(mock(PaymentService.class), PaymentMethod.SANDBOX, null, "pg-payment-key").orderId();
        PaymentService payments = paymentService(true, true);
        PaymentAttemptResponse attempt = transactions.execute(status -> payments.createAttempt(
                "clerk-customer-1", orderId, new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1"));
        assertEquals(Provider.VNPAY_SANDBOX, attempt.provider());
        assertTrue(attempt.redirectUrl().contains("vnp_TxnRef=" + attempt.transactionRef()));

        Map<String, String> callback = signedCallback(attempt.transactionRef(), "23000000", "00", "00");
        VnPayIpnResponse first = transactions.execute(status -> payments.processVnPayIpn(callback));
        VnPayIpnResponse duplicate = transactions.execute(status -> payments.processVnPayIpn(callback));

        assertEquals("00", first.rspCode());
        assertEquals("02", duplicate.rspCode());
        assertEquals("SUCCESS", jdbc.queryForObject(
                "SELECT status FROM payments WHERE id = ?", String.class, attempt.paymentId()));
        assertNotNull(jdbc.queryForObject(
                "SELECT paid_at FROM payments WHERE id = ?", Object.class, attempt.paymentId()));
        assertEquals("PAID", jdbc.queryForObject(
                "SELECT payment_status FROM orders WHERE id = ?", String.class, orderId));
    }

    @Test
    void vnpayFailureAllowsRetryWithMockFallbackAndSwitchingToCod() {
        long orderId = checkout(mock(PaymentService.class), PaymentMethod.SANDBOX, null, "pg-payment-key").orderId();
        PaymentService vnPayMode = paymentService(true, true);
        PaymentAttemptResponse first = transactions.execute(status -> vnPayMode.createAttempt(
                "clerk-customer-1", orderId, new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1"));

        VnPayIpnResponse failed = transactions.execute(status -> vnPayMode.processVnPayIpn(
                signedCallback(first.transactionRef(), "23000000", "24", "02")));
        assertEquals("00", failed.rspCode());
        assertEquals("FAILED", jdbc.queryForObject(
                "SELECT status FROM payments WHERE id = ?", String.class, first.paymentId()));
        assertEquals("FAILED", jdbc.queryForObject(
                "SELECT payment_status FROM orders WHERE id = ?", String.class, orderId));

        PaymentService mockFallbackMode = paymentService(false, true);
        PaymentAttemptResponse mockAttempt = transactions.execute(status -> mockFallbackMode.createAttempt(
                "clerk-customer-1", orderId, new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1"));
        assertEquals(Provider.MOCK_GATEWAY, mockAttempt.provider());
        assertNull(mockAttempt.redirectUrl());

        transactions.executeWithoutResult(status ->
                mockFallbackMode.completeMockAttempt("clerk-customer-1", mockAttempt.paymentId(), Result.FAILED));
        assertEquals("FAILED", jdbc.queryForObject(
                "SELECT payment_status FROM orders WHERE id = ?", String.class, orderId));

        PaymentAttemptResponse codAttempt = transactions.execute(status -> mockFallbackMode.createAttempt(
                "clerk-customer-1", orderId, new CreatePaymentRequest(Provider.COD), "127.0.0.1"));
        assertEquals(Provider.COD, codAttempt.provider());
        assertEquals("COD", jdbc.queryForObject(
                "SELECT payment_method FROM orders WHERE id = ?", String.class, orderId));
        assertEquals("UNPAID", jdbc.queryForObject(
                "SELECT payment_status FROM orders WHERE id = ?", String.class, orderId));

        OrderService orderService = new OrderService(new OrderRepository(jdbc), accounts, mockFallbackMode);
        transactions.executeWithoutResult(status -> {
            orderService.transition("clerk-staff-1", orderId, Status.CONFIRMED, "OK");
            orderService.transition("clerk-staff-1", orderId, Status.PROCESSING, "Pack");
            orderService.transition("clerk-staff-1", orderId, Status.SHIPPING, "Ship");
            orderService.transition("clerk-staff-1", orderId, Status.COMPLETED, "Delivered");
        });
        assertEquals("SUCCESS", jdbc.queryForObject(
                "SELECT status FROM payments WHERE id = ?", String.class, codAttempt.paymentId()));
        assertEquals("PAID", jdbc.queryForObject(
                "SELECT payment_status FROM orders WHERE id = ?", String.class, orderId));
    }

    @Test
    void abandonedPendingSandboxAttemptCanSwitchDirectlyToCodAndBlocksDuplicateMock() {
        long orderId = checkout(mock(PaymentService.class), PaymentMethod.SANDBOX, null, "pg-payment-key").orderId();
        PaymentService payments = paymentService(true, true);
        PaymentAttemptResponse pendingSandbox = transactions.execute(status -> payments.createAttempt(
                "clerk-customer-1", orderId, new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1"));

        PaymentAttemptResponse codAttempt = transactions.execute(status -> payments.createAttempt(
                "clerk-customer-1", orderId, new CreatePaymentRequest(Provider.COD), "127.0.0.1"));

        assertEquals(Provider.COD, codAttempt.provider());
        assertEquals("FAILED", jdbc.queryForObject(
                "SELECT status FROM payments WHERE id = ?", String.class, pendingSandbox.paymentId()));

        VnPayIpnResponse staleIpn = transactions.execute(status -> payments.processVnPayIpn(
                signedCallback(pendingSandbox.transactionRef(), "23000000", "00", "00")));
        assertEquals("02", staleIpn.rspCode());
        assertEquals("COD", jdbc.queryForObject(
                "SELECT payment_method FROM orders WHERE id = ?", String.class, orderId));
        assertEquals("UNPAID", jdbc.queryForObject(
                "SELECT payment_status FROM orders WHERE id = ?", String.class, orderId));

        PaymentService mockOnly = paymentService(false, true);
        PaymentAttemptResponse mock = transactions.execute(status -> mockOnly.createAttempt(
                "clerk-customer-1", orderId, new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1"));
        transactions.executeWithoutResult(status ->
                mockOnly.completeMockAttempt("clerk-customer-1", mock.paymentId(), Result.SUCCESS));
        BusinessException duplicate = assertThrows(BusinessException.class, () ->
                transactions.executeWithoutResult(status ->
                        mockOnly.completeMockAttempt("clerk-customer-1", mock.paymentId(), Result.SUCCESS)));
        assertEquals("PAYMENT_INVALID_STATE", duplicate.code().name());
    }

    @ParameterizedTest
    @EnumSource(Provider.class)
    void checkoutToCompletionAndCancellationReconcilePaymentsStockVoucherAndRevenue(Provider provider) {
        long voucherId = jdbc.queryForObject("""
                INSERT INTO vouchers (code, name, discount_type, discount_value, usage_limit, per_user_limit,
                                      start_at, end_at)
                VALUES ('CHAIN10', 'Integration discount', 'PERCENT', 10, 2, 2,
                        NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 day')
                RETURNING id
                """, Long.class);
        JdbcClient client = JdbcClient.create(jdbc);
        PaymentService payments = paymentService(provider == Provider.VNPAY_SANDBOX, true);
        OrderService orders = new OrderService(new OrderRepository(jdbc), accounts, payments);
        DashboardService dashboard = new DashboardService(new DashboardRepository(client), accounts);
        PaymentMethod method = provider == Provider.COD ? PaymentMethod.COD : PaymentMethod.SANDBOX;

        assertStockAndLedger(5);
        PlacedOrder completed = checkout(payments, method, "CHAIN10", "complete-chain");
        long orderId = completed.orderId();
        var pending = orders.customerOrder("clerk-customer-1", orderId);
        assertEquals(Status.PENDING, pending.status());
        assertEquals("UNPAID", pending.paymentStatus());
        assertEquals(new BigDecimal("210000.00"), pending.finalTotal());
        assertStockAndLedger(3);
        assertVoucherUsage(voucherId, 1);
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM cart_items", Integer.class));

        CatalogService catalog = new CatalogService(new CatalogRepository(client));
        var repriced = transactions.execute(status -> catalog.saveVariant(productId, variantId,
                new VariantInput("SKU-R5", "Repriced Box", new BigDecimal("140000"), new BigDecimal("120000"),
                        2, true)));
        assertEquals(0, new BigDecimal("120000").compareTo(repriced.salePrice()));
        var afterPriceChange = orders.customerOrder("clerk-customer-1", orderId);
        assertEquals(pending.items(), afterPriceChange.items());
        assertEquals(pending.finalTotal(), afterPriceChange.finalTotal());

        settleOnlinePayment(payments, completed, provider, "21000000");
        assertPayment(orderId, provider == Provider.COD ? "PENDING" : "SUCCESS",
                provider == Provider.COD ? "UNPAID" : "PAID");
        assertRevenue(dashboard, "0.00", 0);
        for (Status next : List.of(Status.CONFIRMED, Status.PROCESSING, Status.SHIPPING, Status.COMPLETED)) {
            var updated = transactions.execute(status -> orders.transition("clerk-staff-1", orderId, next, null));
            assertEquals(next, updated.status());
        }
        assertPayment(orderId, "SUCCESS", "PAID");
        assertStockAndLedger(3);
        assertRevenue(dashboard, "210000.00", 1);

        fillCart();
        PlacedOrder cancelled = checkout(payments, method, "CHAIN10", "cancel-chain");
        long cancelledId = cancelled.orderId();
        assertEquals(new BigDecimal("246000.00"), orders.customerOrder("clerk-customer-1", cancelledId).finalTotal());
        assertStockAndLedger(1);
        assertVoucherUsage(voucherId, 2);
        settleOnlinePayment(payments, cancelled, provider, "24600000");
        var cancelledOrder = transactions.execute(status ->
                orders.cancelCustomerOrder("clerk-customer-1", cancelledId, "Customer cancelled"));
        assertEquals(Status.CANCELLED, cancelledOrder.status());
        assertPayment(cancelledId, provider == Provider.COD ? "FAILED" : "REFUNDED",
                provider == Provider.COD ? "FAILED" : "REFUNDED");

        BusinessException duplicate = assertThrows(BusinessException.class, () -> transactions.execute(status ->
                orders.cancelCustomerOrder("clerk-customer-1", cancelledId, "Repeated cancellation")));
        assertEquals("ORDER_CANCELLATION_NOT_ALLOWED", duplicate.code().name());
        assertStockAndLedger(3);
        assertEquals(List.of(2), jdbc.queryForList("""
                SELECT quantity_change FROM inventory_transactions
                WHERE order_id = ? AND variant_id = ? AND transaction_type = 'ORDER_CANCEL_RESTOCK'
                """, Integer.class, cancelledId, variantId));
        assertVoucherUsage(voucherId, 1);
        assertRevenue(dashboard, "210000.00", 1);
    }

    private void settleOnlinePayment(PaymentService payments, PlacedOrder placed, Provider provider, String amount) {
        if (provider == Provider.COD) {
            assertNull(placed.paymentAttempt());
            return;
        }
        var attempt = placed.paymentAttempt();
        assertEquals(provider, attempt.provider());
        if (provider == Provider.VNPAY_SANDBOX) {
            assertTrue(attempt.redirectUrl().contains("vnp_TxnRef=" + attempt.transactionRef()));
            var result = transactions.execute(status -> payments.processVnPayIpn(
                    signedCallback(attempt.transactionRef(), amount, "00", "00")));
            assertEquals("00", result.rspCode());
        } else {
            transactions.executeWithoutResult(status ->
                    payments.completeMockAttempt("clerk-customer-1", attempt.paymentId(), Result.SUCCESS));
        }
    }

    private void assertStockAndLedger(int expected) {
        assertEquals(expected, jdbc.queryForObject(
                "SELECT stock_quantity FROM product_variants WHERE id = ?", Integer.class, variantId));
        assertEquals(expected, jdbc.queryForObject(
                "SELECT SUM(quantity_change) FROM inventory_transactions WHERE variant_id = ?", Integer.class, variantId));
    }

    private void assertVoucherUsage(long voucherId, int expected) {
        assertEquals(expected, jdbc.queryForObject("SELECT used_count FROM vouchers WHERE id = ?", Integer.class, voucherId));
    }

    private void assertPayment(long orderId, String paymentStatus, String orderPaymentStatus) {
        assertEquals(paymentStatus, jdbc.queryForObject("SELECT status FROM payments WHERE order_id = ?", String.class, orderId));
        assertEquals(orderPaymentStatus, jdbc.queryForObject("SELECT payment_status FROM orders WHERE id = ?", String.class, orderId));
    }

    private void assertRevenue(DashboardService dashboard, String amount, long completedOrders) {
        var summary = transactions.execute(status -> dashboard.summary("clerk-staff-1", null, null, null, null));
        assertEquals(new BigDecimal(amount), summary.totalRevenue());
        assertEquals(completedOrders, summary.completedOrders());
    }

    private PaymentService paymentService(boolean vnPayEnabled, boolean mockEnabled) {
        MockEnvironment env = new MockEnvironment();
        env.setActiveProfiles("dev");
        PaymentProperties.VnPay vnPay = new PaymentProperties.VnPay(vnPayEnabled,
                "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html", "TEST1234", HASH_SECRET,
                "https://api.example.test/api/v1/payments/vnpay/return",
                "https://api.example.test/api/v1/payments/vnpay/ipn", 15);
        PaymentProperties properties = new PaymentProperties(mockEnabled,
                "http://localhost:5173/payment/result", vnPay);
        return new PaymentService(new OrderRepository(jdbc), new PaymentRepository(jdbc),
                accounts, properties, new VnPayGateway(properties), new ObjectMapper(), env);
    }

    private Map<String, String> signedCallback(String txnRef, String amount, String responseCode, String status) {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("vnp_TmnCode", "TEST1234");
        params.put("vnp_TxnRef", txnRef);
        params.put("vnp_Amount", amount);
        params.put("vnp_ResponseCode", responseCode);
        params.put("vnp_TransactionStatus", status);
        params.put("vnp_SecureHash", VnPaySignature.sign(params, HASH_SECRET));
        return params;
    }

    private long insertUser(String clerkId, String email, String role) {
        return jdbc.queryForObject("""
                INSERT INTO users (clerk_user_id, full_name, email, role)
                VALUES (?, ?, ?, ?) RETURNING id
                """, Long.class, clerkId, role, email, role);
    }

    private static User actor(long id, User.Role role) {
        User user = new User();
        user.setId(id);
        user.setRole(role);
        user.setStatus(User.Status.ACTIVE);
        return user;
    }
}
