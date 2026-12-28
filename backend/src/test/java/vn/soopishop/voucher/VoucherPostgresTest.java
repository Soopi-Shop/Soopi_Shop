package vn.soopishop.voucher;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.order.OrderRepository;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.concurrent.*;
import static org.mockito.Mockito.*;

import static org.junit.jupiter.api.Assertions.*;
import static vn.soopishop.voucher.VoucherDtos.*;

@Testcontainers(disabledWithoutDocker = true)
class VoucherPostgresTest {
    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");

    static DriverManagerDataSource source;
    JdbcTemplate jdbc;
    JdbcClient client;
    VoucherRepository repository;
    VoucherService service;
    OrderRepository orderRepository;
    long categoryId;
    long userId;
    DataSourceTransactionManager transactions;

    @BeforeAll
    static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }

    @BeforeEach
    void setup() {
        jdbc = new JdbcTemplate(source);
        jdbc.execute("TRUNCATE order_items, orders, vouchers, categories, brands, users RESTART IDENTITY CASCADE");
        client = JdbcClient.create(source);
        repository = spy(new VoucherRepository(client));
        transactions = new DataSourceTransactionManager(source);
        service = proxy(new VoucherService(repository));
        orderRepository = new OrderRepository(jdbc);

        userId = client.sql("INSERT INTO users (clerk_user_id, full_name, email, role) VALUES ('user_cust', 'Khách Hàng', 'cust@example.com', 'CUSTOMER') RETURNING id")
                .query(Long.class).single();
        categoryId = client.sql("INSERT INTO categories (name, slug) VALUES ('RAM', 'ram') RETURNING id")
                .query(Long.class).single();
        long brandId = jdbc.queryForObject("INSERT INTO brands (name, slug) VALUES ('Brand', 'brand') RETURNING id", Long.class);
        long productId = jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug)
                VALUES (?, ?, 'RAM', 'ram-item') RETURNING id
                """, Long.class, categoryId, brandId);
        long variantId = jdbc.queryForObject("""
                INSERT INTO product_variants (product_id, sku, variant_name, sale_price, list_price)
                VALUES (?, 'RAM-01', '16 GB', 500000, 600000) RETURNING id
                """, Long.class, productId);
        long cartId = jdbc.queryForObject("INSERT INTO carts (user_id) VALUES (?) RETURNING id", Long.class, userId);
        jdbc.update("INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES (?, ?, 2)", cartId, variantId);
    }

    private VoucherService proxy(VoucherService target) {
        var advice = new TransactionInterceptor();
        advice.setTransactionManager(transactions);
        advice.setTransactionAttributeSource(new AnnotationTransactionAttributeSource());
        var factory = new ProxyFactory(target);
        factory.setProxyTargetClass(true);
        factory.addAdvice(advice);
        return (VoucherService) factory.getProxy();
    }

    private VoucherInput input(int limit, Long category) {
        var now = OffsetDateTime.now(ZoneOffset.UTC);
        return new VoucherInput("TEST10", "Test", DiscountType.PERCENT, BigDecimal.TEN, null,
                BigDecimal.ZERO, limit, 1, category, now.minusDays(1), now.plusDays(1), true);
    }

    @Test
    void rejectsEveryKindOfInactiveCartItem() {
        service.create(input(10, null));
        for (String table : new String[]{"product_variants", "products", "categories", "brands"}) {
            String column = table.equals("products") ? "status" : "is_active";
            jdbc.update("UPDATE " + table + " SET " + column + " = " + (table.equals("products") ? "'INACTIVE'" : "FALSE"));
            var error = assertThrows(BusinessException.class,
                    () -> service.apply("user_cust", new ApplyVoucherRequest("TEST10")));
            assertEquals(ErrorCode.CART_ITEM_INACTIVE, error.code());
            jdbc.update("UPDATE " + table + " SET " + column + " = " + (table.equals("products") ? "'ACTIVE'" : "TRUE"));
        }
    }

    @Test
    void includesActiveDescendantsButRejectsInactiveVoucherCategory() {
        long parent = jdbc.queryForObject("INSERT INTO categories (name, slug) VALUES ('Parent', 'parent') RETURNING id", Long.class);
        jdbc.update("UPDATE categories SET parent_id = ? WHERE id = ?", parent, categoryId);
        var voucher = service.create(input(10, parent));
        assertEquals(0, new BigDecimal("100000").compareTo(
                service.apply("user_cust", new ApplyVoucherRequest("TEST10")).voucherDiscount()));
        jdbc.update("UPDATE categories SET is_active = FALSE WHERE id = ?", parent);
        assertEquals(ErrorCode.VOUCHER_CATEGORY_MISMATCH, assertThrows(BusinessException.class,
                () -> service.apply("user_cust", new ApplyVoucherRequest("TEST10"))).code());
        assertEquals(ErrorCode.CATALOG_NOT_FOUND, assertThrows(BusinessException.class,
                () -> service.update(voucher.id(), input(10, parent))).code());
    }

    @Test
    void applyUsesOneReadOnlySnapshotEvenWhenQuotaChangesBetweenQueries() {
        var voucher = service.create(input(10, null));
        doAnswer(call -> {
            assertEquals("repeatable read", jdbc.queryForObject("SHOW transaction_isolation", String.class));
            assertEquals("on", jdbc.queryForObject("SHOW transaction_read_only", String.class));
            // A separate connection commits after apply has acquired its snapshot.
            try (var connection = source.getConnection(); var statement = connection.prepareStatement(
                    "UPDATE vouchers SET used_count = usage_limit WHERE id = ?")) {
                statement.setLong(1, voucher.id());
                statement.executeUpdate();
            }
            return call.callRealMethod();
        }).when(repository).findCartSubtotals(userId);
        assertNotNull(service.apply("user_cust", new ApplyVoucherRequest("TEST10")));
        assertEquals(ErrorCode.VOUCHER_USAGE_LIMIT_EXCEEDED, assertThrows(BusinessException.class,
                () -> service.apply("user_cust", new ApplyVoucherRequest("TEST10"))).code());
    }

    @Test
    void adminWaitsForCheckoutAndValidatesLatestUsedCount() throws Exception {
        var voucher = service.create(input(10, null));
        jdbc.update("UPDATE vouchers SET used_count = 5 WHERE id = ?", voucher.id());
        var started = new CountDownLatch(1);
        doAnswer(call -> {
            started.countDown();
            return call.callRealMethod();
        }).when(repository).findByIdForUpdate(voucher.id());
        try (var executor = Executors.newSingleThreadExecutor()) {
            Future<BusinessException> result = new TransactionTemplate(transactions).execute(status -> {
                jdbc.update("UPDATE vouchers SET used_count = 6 WHERE id = ?", voucher.id());
                var future = executor.submit(() -> assertThrows(BusinessException.class,
                        () -> service.update(voucher.id(), input(5, null))));
                try {
                    assertTrue(started.await(5, TimeUnit.SECONDS));
                    assertThrows(TimeoutException.class, () -> future.get(200, TimeUnit.MILLISECONDS));
                } catch (InterruptedException error) {
                    Thread.currentThread().interrupt();
                    throw new AssertionError(error);
                }
                return future;
            });
            assertNotNull(result);
            assertEquals(ErrorCode.VALIDATION_ERROR, result.get(5, TimeUnit.SECONDS).code());
        }
        assertEquals(10, service.get(voucher.id()).usageLimit());
        assertEquals(6, service.get(voucher.id()).usedCount());
    }

    @Test
    void crudSearchAndUniqueCodeWorkOnRealPostgres() {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        VoucherAdminView created = service.create(new VoucherInput(
                "soopi10", "Giảm 10%", DiscountType.PERCENT, new BigDecimal("10"),
                new BigDecimal("500000"), new BigDecimal("1000000"), 50, 2, categoryId,
                now.minusHours(1), now.plusDays(7), true
        ));
        assertEquals("SOOPI10", created.code());
        assertEquals("RAM", created.applicableCategoryName());

        BusinessException dup = assertThrows(BusinessException.class, () -> service.create(new VoucherInput(
                "SOOPI10", "Trùng mã", DiscountType.FIXED, new BigDecimal("50000"),
                null, BigDecimal.ZERO, 10, 1, null, now.minusHours(1), now.plusDays(1), true
        )));
        assertEquals(ErrorCode.VOUCHER_CODE_ALREADY_EXISTS, dup.code());

        VoucherPage page = service.list("SOOPI", true, null, 0, 20);
        assertEquals(1, page.totalElements());

        VoucherAdminView toggled = service.updateStatus(created.id(), false);
        assertFalse(toggled.active());
    }

    @Test
    void filterByDiscountTypeWorksOnRealPostgres() {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        service.create(new VoucherInput(
                "PCT10", "Giảm 10%", DiscountType.PERCENT, new BigDecimal("10"),
                new BigDecimal("500000"), new BigDecimal("1000000"), 50, 2, null,
                now.minusHours(1), now.plusDays(7), true
        ));
        service.create(new VoucherInput(
                "FIX100", "Giảm 100K", DiscountType.FIXED, new BigDecimal("100000"),
                null, new BigDecimal("500000"), 20, 1, null,
                now.minusHours(1), now.plusDays(7), true
        ));

        VoucherPage all = service.list("", null, null, 0, 20);
        assertEquals(2, all.totalElements());

        VoucherPage percentOnly = service.list("", null, DiscountType.PERCENT, 0, 20);
        assertEquals(1, percentOnly.totalElements());
        assertEquals("PCT10", percentOnly.items().getFirst().code());

        VoucherPage fixedOnly = service.list("", null, DiscountType.FIXED, 0, 20);
        assertEquals(1, fixedOnly.totalElements());
        assertEquals("FIX100", fixedOnly.items().getFirst().code());
    }

    @Test
    void perUserLimitIgnoresCancelledOrdersAndRestoreVoucherUsageStillWorks() {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        VoucherAdminView voucher = service.create(new VoucherInput(
                "ONCEONLY", "Dùng 1 lần", DiscountType.FIXED, new BigDecimal("200000"),
                null, new BigDecimal("500000"), 10, 1, categoryId,
                now.minusDays(1), now.plusDays(7), true
        ));

        // 1. Cancelled order should NOT block per_user_limit
        jdbc.update("""
                INSERT INTO orders (order_code, user_id, voucher_id, status, payment_method, payment_status,
                                    recipient_name, recipient_phone, shipping_address, subtotal_amount,
                                    voucher_discount, shipping_fee, final_total)
                VALUES ('ORD-CANCEL', ?, ?, 'CANCELLED', 'COD', 'UNPAID', 'A', '0900000000', 'HCM',
                        1000000, 200000, 0, 800000)
                """, userId, voucher.id());

        ApplyVoucherResponse ok = service.apply("user_cust",
                new ApplyVoucherRequest("ONCEONLY"));
        assertEquals(0, new BigDecimal("1000000").compareTo(ok.subtotalAmount()));
        assertEquals(0, new BigDecimal("830000").compareTo(ok.finalTotal()));
        assertEquals(0, service.get(voucher.id()).usedCount());

        // 2. Non-cancelled order MUST block per_user_limit
        jdbc.update("""
                INSERT INTO orders (order_code, user_id, voucher_id, status, payment_method, payment_status,
                                    recipient_name, recipient_phone, shipping_address, subtotal_amount,
                                    voucher_discount, shipping_fee, final_total)
                VALUES ('ORD-ACTIVE', ?, ?, 'PENDING', 'COD', 'UNPAID', 'A', '0900000000', 'HCM',
                        1000000, 200000, 0, 800000)
                """, userId, voucher.id());

        BusinessException limitErr = assertThrows(BusinessException.class, () ->
                service.apply("user_cust", new ApplyVoucherRequest("ONCEONLY")));
        assertEquals(ErrorCode.VOUCHER_USAGE_LIMIT_EXCEEDED, limitErr.code());

        // 3. Verify OrderRepository.restoreVoucherUsage compatibility
        jdbc.update("UPDATE vouchers SET used_count = 3 WHERE id = ?", voucher.id());
        orderRepository.restoreVoucherUsage(voucher.id());
        assertEquals(2, service.get(voucher.id()).usedCount());
    }
}
