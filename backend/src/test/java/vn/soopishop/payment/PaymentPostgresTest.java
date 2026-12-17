package vn.soopishop.payment;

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
import vn.soopishop.order.CheckoutDtos.CheckoutRequest;
import vn.soopishop.order.CheckoutDtos.NewAddress;
import vn.soopishop.order.CheckoutDtos.PaymentMethod;
import vn.soopishop.order.CheckoutRepository;
import vn.soopishop.order.CheckoutService;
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

import java.util.LinkedHashMap;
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
    private long orderId;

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
        long productId = jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug) VALUES (?, ?, 'Ryzen', 'ryzen') RETURNING id
                """, Long.class, categoryId, brandId);
        long variantId = jdbc.queryForObject("""
                INSERT INTO product_variants (product_id, sku, variant_name, list_price, sale_price, stock_quantity)
                VALUES (?, 'SKU-R5', 'Box', 120000, 100000, 5) RETURNING id
                """, Long.class, productId);
        long cartId = jdbc.queryForObject("INSERT INTO carts (user_id) VALUES (?) RETURNING id", Long.class, userId);
        jdbc.update("INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES (?, ?, 2)", cartId, variantId);

        CheckoutService checkoutService = new CheckoutService(
                new CheckoutRepository(jdbc), accounts, mock(PaymentService.class));
        orderId = transactions.execute(status -> checkoutService.createOrder("clerk-customer-1",
                new CheckoutRequest(null,
                        new NewAddress("Customer", "0900000000", "HCM", "Q1", "P1", "1 Street"),
                        PaymentMethod.SANDBOX, null, null),
                "pg-payment-key", "a".repeat(64)));
    }

    @Test
    void vnpayIpnSuccessUpdatesPaymentAndOrderIdempotently() {
        PaymentService payments = paymentService(true, true);
        PaymentAttemptResponse attempt = transactions.execute(status -> payments.createAttempt(
                "clerk-customer-1", orderId, new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1"));
        assertEquals(Provider.VNPAY_SANDBOX, attempt.provider());
        assertTrue(attempt.redirectUrl().contains("vnp_TxnRef=" + attempt.transactionRef()));

        Map<String, String> callback = signedCallback(attempt.transactionRef(), "20000000", "00", "00");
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
        PaymentService vnPayMode = paymentService(true, true);
        PaymentAttemptResponse first = transactions.execute(status -> vnPayMode.createAttempt(
                "clerk-customer-1", orderId, new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1"));

        VnPayIpnResponse failed = transactions.execute(status -> vnPayMode.processVnPayIpn(
                signedCallback(first.transactionRef(), "20000000", "24", "02")));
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
        PaymentService payments = paymentService(true, true);
        PaymentAttemptResponse pendingSandbox = transactions.execute(status -> payments.createAttempt(
                "clerk-customer-1", orderId, new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1"));

        PaymentAttemptResponse codAttempt = transactions.execute(status -> payments.createAttempt(
                "clerk-customer-1", orderId, new CreatePaymentRequest(Provider.COD), "127.0.0.1"));

        assertEquals(Provider.COD, codAttempt.provider());
        assertEquals("FAILED", jdbc.queryForObject(
                "SELECT status FROM payments WHERE id = ?", String.class, pendingSandbox.paymentId()));

        VnPayIpnResponse staleIpn = transactions.execute(status -> payments.processVnPayIpn(
                signedCallback(pendingSandbox.transactionRef(), "20000000", "00", "00")));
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
