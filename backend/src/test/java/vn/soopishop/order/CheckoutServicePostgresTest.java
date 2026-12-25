package vn.soopishop.order;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.inventory.InventoryDtos.StockInRequest;
import vn.soopishop.inventory.InventoryRepository;
import vn.soopishop.inventory.InventoryService;
import vn.soopishop.order.CheckoutDtos.CheckoutRequest;
import vn.soopishop.order.CheckoutDtos.NewAddress;
import vn.soopishop.order.CheckoutDtos.PaymentMethod;
import vn.soopishop.payment.PaymentService;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.voucher.VoucherDtos.ApplyVoucherRequest;
import vn.soopishop.voucher.VoucherRepository;
import vn.soopishop.voucher.VoucherService;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Exercises checkout SQL and transaction behavior against PostgreSQL 16. */
@Testcontainers(disabledWithoutDocker = true)
class CheckoutServicePostgresTest {

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;

    private JdbcTemplate jdbc;
    private UserAccountService accounts;
    private PaymentService payments;
    private CheckoutService service;
    private TransactionTemplate transactions;
    private long userId;
    private long categoryId;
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
        payments = mock(PaymentService.class);
        service = new CheckoutService(new CheckoutRepository(jdbc), accounts, payments);
        transactions = new TransactionTemplate(new DataSourceTransactionManager(source));

        userId = user("clerk-customer-1", "customer1@example.com");
        when(accounts.loadOrProvision("clerk-customer-1")).thenReturn(customer(userId));
        long brandId = jdbc.queryForObject("""
                INSERT INTO brands (name, slug) VALUES ('Test Brand', 'test-brand') RETURNING id
                """, Long.class);
        categoryId = jdbc.queryForObject("""
                INSERT INTO categories (name, slug) VALUES ('Test Category', 'test-category') RETURNING id
                """, Long.class);
        long productId = jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug)
                VALUES (?, ?, 'Test Product', 'test-product') RETURNING id
                """, Long.class, categoryId, brandId);
        variantId = variant(productId, "SKU-1", 4, "80.00", "100.00");
        cartId = cart(userId, variantId, 2);
    }

    @Test
    void checkoutSnapshotsCurrentPricesAndConsumesStockAndVoucherAtomically() {
        long voucherId = jdbc.queryForObject("""
                INSERT INTO vouchers
                  (code, name, discount_type, discount_value, min_order_value, usage_limit,
                   start_at, end_at, applicable_category_id)
                VALUES ('SAVE10', 'Ten percent', 'PERCENT', 10, 100, 5,
                        NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 day', ?)
                RETURNING id
                """, Long.class, categoryId);

        long orderId = transactions.execute(status -> service.createOrder("clerk-customer-1",
                request("SAVE10", PaymentMethod.COD), "checkout-voucher-key", "a".repeat(64)));

        var item = new OrderRepository(jdbc).findItems(orderId).getFirst();
        assertEquals("Test Product", item.productName());
        assertEquals("Test Variant", item.variantName());
        assertEquals("SKU-1", item.sku());
        assertMoney("100.00", item.listPrice());
        assertMoney("80.00", item.unitPrice());
        assertMoney("160.00", item.lineSubtotal());
        assertMoney("30144.00", jdbc.queryForObject(
                "SELECT final_total FROM orders WHERE id = ?", BigDecimal.class, orderId));
        assertEquals(2, jdbc.queryForObject(
                "SELECT stock_quantity FROM product_variants WHERE id = ?", Integer.class, variantId));
        assertEquals(1, jdbc.queryForObject(
                "SELECT used_count FROM vouchers WHERE id = ?", Integer.class, voucherId));
        assertEquals(-2, jdbc.queryForObject("""
                SELECT quantity_change FROM inventory_transactions
                WHERE order_id = ? AND transaction_type = 'ORDER_DEDUCT'
                """, Integer.class, orderId));
        assertEquals(0, jdbc.queryForObject(
                "SELECT COUNT(*) FROM cart_items WHERE cart_id = ?", Integer.class, cartId));

        jdbc.update("""
                UPDATE products SET name = 'Renamed Product' WHERE id = (
                  SELECT product_id FROM product_variants WHERE id = ?)
                """, variantId);
        jdbc.update("""
                UPDATE product_variants SET variant_name = 'Renamed Variant', sale_price = 90
                WHERE id = ?
                """, variantId);
        item = new OrderRepository(jdbc).findItems(orderId).getFirst();
        assertEquals("Test Product", item.productName());
        assertEquals("Test Variant", item.variantName());
        assertMoney("80.00", item.unitPrice());
        assertMoney("30144.00", jdbc.queryForObject(
                "SELECT final_total FROM orders WHERE id = ?", BigDecimal.class, orderId));
    }

    @Test
    void parentCategoryVoucherGivesTheSameTotalsInCartPreviewAndOrder() {
        long parentId = category("Parent", "parent");
        jdbc.update("UPDATE categories SET parent_id = ? WHERE id = ?", parentId, categoryId);
        voucher("PARENT", "0", parentId);

        assertCartPreviewAndOrderAgree("PARENT", "16.00", "30144.00");
    }

    @Test
    void voucherMinimumUsesTheWholeCartWhileTheDiscountUsesItsCategory() {
        addOtherCategoryItem();
        voucher("MIN260", "260", categoryId);

        assertCartPreviewAndOrderAgree("MIN260", "16.00", "30244.00");
    }

    @Test
    void voucherMinimumAboveTheWholeCartIsRejected() {
        addOtherCategoryItem();
        voucher("MIN261", "260.01", categoryId);

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.preview("clerk-customer-1", "MIN261"));
        assertEquals("CHECKOUT_VOUCHER_INVALID", error.code().name());
    }

    @Test
    void inactiveChildCategoryIsNotEligibleForParentVoucher() {
        long parentId = category("Parent", "parent");
        jdbc.update("UPDATE categories SET parent_id = ?, is_active = FALSE WHERE id = ?", parentId, categoryId);
        voucher("PARENT", "0", parentId);

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.preview("clerk-customer-1", "PARENT"));
        assertEquals("CHECKOUT_VOUCHER_INVALID", error.code().name());
    }

    @Test
    void orderWithoutVoucherStoresShippingFee() {
        long orderId = transactions.execute(status -> service.createOrder("clerk-customer-1",
                request(null, PaymentMethod.COD), "shipping-key", "a".repeat(64)));

        assertMoney("30000", jdbc.queryForObject(
                "SELECT shipping_fee FROM orders WHERE id = ?", BigDecimal.class, orderId));
        assertMoney("30160", jdbc.queryForObject(
                "SELECT final_total FROM orders WHERE id = ?", BigDecimal.class, orderId));
        assertMoney("30160", jdbc.queryForObject(
                "SELECT amount FROM payments WHERE order_id = ?", BigDecimal.class, orderId));
    }

    @Test
    void insufficientStockCreatesNoPartialOrderOrInventoryChanges() {
        jdbc.update("UPDATE product_variants SET stock_quantity = 1 WHERE id = ?", variantId);

        BusinessException error = assertThrows(BusinessException.class,
                () -> transactions.execute(status ->
                        service.createOrder("clerk-customer-1", request(null, PaymentMethod.COD),
                                "out-of-stock-key", "b".repeat(64))));

        assertEquals("CHECKOUT_OUT_OF_STOCK", error.code().name());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM orders", Integer.class));
        assertEquals(1, jdbc.queryForObject(
                "SELECT stock_quantity FROM product_variants WHERE id = ?", Integer.class, variantId));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM inventory_transactions", Integer.class));
        assertEquals(1, jdbc.queryForObject(
                "SELECT COUNT(*) FROM cart_items WHERE cart_id = ?", Integer.class, cartId));
    }

    @Test
    void simultaneousCheckoutsCannotOversellAndReconcileWithInventoryLedger() throws Exception {
        int availableUnits = 3;
        int buyers = 8;
        jdbc.update("UPDATE product_variants SET stock_quantity = 0 WHERE id = ?", variantId);
        jdbc.update("UPDATE cart_items SET quantity = 1 WHERE cart_id = ?", cartId);
        long staffId = user("clerk-stock-staff", "stock-staff@example.com");
        jdbc.update("UPDATE users SET role = 'STAFF' WHERE id = ?", staffId);
        User staff = customer(staffId);
        staff.setRole(User.Role.STAFF);
        when(accounts.loadOrProvision("clerk-stock-staff")).thenReturn(staff);
        InventoryService inventory = new InventoryService(
                new InventoryRepository(JdbcClient.create(jdbc)), accounts);
        transactions.executeWithoutResult(status ->
                inventory.stockIn("clerk-stock-staff", new StockInRequest(variantId, availableUnits, "Opening stock")));
        for (int buyer = 2; buyer <= buyers; buyer++) {
            String clerkId = "clerk-customer-" + buyer;
            long buyerId = user(clerkId, "customer" + buyer + "@example.com");
            when(accounts.loadOrProvision(clerkId)).thenReturn(customer(buyerId));
            cart(buyerId, variantId, 1);
        }

        CountDownLatch ready = new CountDownLatch(buyers);
        CountDownLatch start = new CountDownLatch(1);
        var results = new ArrayList<Future<Integer>>();
        var pool = Executors.newFixedThreadPool(buyers);
        try {
            for (int buyer = 1; buyer <= buyers; buyer++) {
                String clerkId = "clerk-customer-" + buyer;
                results.add(pool.submit(() -> tryCheckout(clerkId, ready, start)));
            }
            assertTrue(ready.await(5, TimeUnit.SECONDS));
            start.countDown();
            int successful = 0;
            for (var result : results) {
                successful += result.get(10, TimeUnit.SECONDS);
            }
            assertEquals(availableUnits, successful);
        } finally {
            pool.shutdownNow();
        }

        assertEquals(0, jdbc.queryForObject(
                "SELECT stock_quantity FROM product_variants WHERE id = ?", Integer.class, variantId));
        assertEquals(availableUnits, jdbc.queryForObject("SELECT COUNT(*) FROM orders", Integer.class));
        assertEquals(availableUnits, jdbc.queryForObject("SELECT COUNT(*) FROM payments", Integer.class));
        assertEquals(buyers - availableUnits, jdbc.queryForObject("SELECT COUNT(*) FROM cart_items", Integer.class));
        assertEquals(availableUnits, jdbc.queryForObject("""
                SELECT COUNT(*) FROM inventory_transactions
                WHERE variant_id = ? AND transaction_type = 'ORDER_DEDUCT' AND quantity_change = -1
                """, Integer.class, variantId));
        assertEquals(0, jdbc.queryForObject("""
                SELECT COUNT(*) FROM inventory_transactions
                WHERE variant_id = ? AND (quantity_before < 0 OR quantity_after < 0)
                """, Integer.class, variantId));
        assertEquals(0, jdbc.queryForObject("""
                SELECT SUM(quantity_change) FROM inventory_transactions WHERE variant_id = ?
                """, Integer.class, variantId));
    }

    private int tryCheckout(String clerkUserId, CountDownLatch ready, CountDownLatch start) throws Exception {
        ready.countDown();
        assertTrue(start.await(5, TimeUnit.SECONDS));
        try {
            transactions.execute(status -> service.createOrder(clerkUserId, request(null, PaymentMethod.COD),
                    "parallel-key", "c".repeat(64)));
            return 1;
        } catch (BusinessException ex) {
            assertEquals("CHECKOUT_OUT_OF_STOCK", ex.code().name());
            return 0;
        }
    }

    @Test
    void repeatedCheckoutKeyReturnsTheOriginalOrderWithoutRepeatingInventoryEffects() {
        String key = "repeat-checkout-key";
        String hash = "d".repeat(64);

        long first = transactions.execute(status -> service.createOrder("clerk-customer-1",
                request(null, PaymentMethod.COD), key, hash));
        long retry = transactions.execute(status -> service.createOrder("clerk-customer-1",
                request(null, PaymentMethod.COD), key, hash));

        assertEquals(first, retry);
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM orders", Integer.class));
        assertEquals(2, jdbc.queryForObject(
                "SELECT stock_quantity FROM product_variants WHERE id = ?", Integer.class, variantId));
        assertEquals(1, jdbc.queryForObject(
                "SELECT COUNT(*) FROM inventory_transactions WHERE transaction_type = 'ORDER_DEDUCT'",
                Integer.class));
    }

    @Test
    void sameCheckoutKeyWithDifferentRequestFingerprintIsRejected() {
        String key = "reused-checkout-key";

        transactions.execute(status -> service.createOrder("clerk-customer-1",
                request(null, PaymentMethod.COD), key, "e".repeat(64)));
        BusinessException error = assertThrows(BusinessException.class,
                () -> transactions.execute(status -> service.createOrder("clerk-customer-1",
                        request(null, PaymentMethod.COD), key, "f".repeat(64))));

        assertEquals("CHECKOUT_IDEMPOTENCY_KEY_REUSED", error.code().name());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM orders", Integer.class));
    }

    @Test
    void unavailableSandboxPaymentRollsBackOrderStockVoucherAndCart() {
        long voucherId = jdbc.queryForObject("""
                INSERT INTO vouchers
                  (code, name, discount_type, discount_value, min_order_value, usage_limit,
                   start_at, end_at, applicable_category_id)
                VALUES ('ROLLBACK10', 'Ten percent', 'PERCENT', 10, 100, 5,
                        NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 day', ?)
                RETURNING id
                """, Long.class, categoryId);
        when(payments.createAttempt(anyString(), anyLong(), any(), anyString()))
                .thenThrow(new BusinessException(ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE));

        BusinessException error = assertThrows(BusinessException.class,
                () -> transactions.execute(status -> service.placeOrder("clerk-customer-1",
                        request("ROLLBACK10", PaymentMethod.SANDBOX), "sandbox-unavailable-key",
                        "g".repeat(64), "127.0.0.1")));

        assertEquals("PAYMENT_PROVIDER_UNAVAILABLE", error.code().name());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM orders", Integer.class));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM payments", Integer.class));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM inventory_transactions", Integer.class));
        assertEquals(4, jdbc.queryForObject(
                "SELECT stock_quantity FROM product_variants WHERE id = ?", Integer.class, variantId));
        assertEquals(0, jdbc.queryForObject(
                "SELECT used_count FROM vouchers WHERE id = ?", Integer.class, voucherId));
        assertEquals(1, jdbc.queryForObject(
                "SELECT COUNT(*) FROM cart_items WHERE cart_id = ?", Integer.class, cartId));
    }

    private void assertCartPreviewAndOrderAgree(String code, String discount, String finalTotal) {
        var cart = new VoucherService(new VoucherRepository(JdbcClient.create(jdbc)))
                .apply("clerk-customer-1", new ApplyVoucherRequest(code));
        var preview = service.preview("clerk-customer-1", code);
        long orderId = transactions.execute(status -> service.createOrder("clerk-customer-1",
                request(code, PaymentMethod.COD), "agree-key", "a".repeat(64)));

        assertMoney(discount, cart.voucherDiscount());
        assertMoney(finalTotal, cart.finalTotal());
        assertMoney(discount, preview.voucherDiscount());
        assertMoney(finalTotal, preview.finalTotal());
        assertMoney(discount, jdbc.queryForObject(
                "SELECT voucher_discount FROM orders WHERE id = ?", BigDecimal.class, orderId));
        assertMoney(finalTotal, jdbc.queryForObject(
                "SELECT final_total FROM orders WHERE id = ?", BigDecimal.class, orderId));
    }

    private long category(String name, String slug) {
        return jdbc.queryForObject("INSERT INTO categories (name, slug) VALUES (?, ?) RETURNING id",
                Long.class, name, slug);
    }

    private void addOtherCategoryItem() {
        long productId = jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug)
                SELECT ?, id, 'Other Product', 'other-product' FROM brands RETURNING id
                """, Long.class, category("Other", "other"));
        jdbc.update("INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES (?, ?, 1)",
                cartId, variant(productId, "SKU-2", 4, "100.00", "100.00"));
    }

    private void voucher(String code, String minOrderValue, long applicableCategoryId) {
        jdbc.update("""
                INSERT INTO vouchers
                  (code, name, discount_type, discount_value, min_order_value, usage_limit,
                   start_at, end_at, applicable_category_id)
                VALUES (?, 'Ten percent', 'PERCENT', 10, ?, 5,
                        NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 day', ?)
                """, code, new BigDecimal(minOrderValue), applicableCategoryId);
    }

    private CheckoutRequest request(String voucherCode, PaymentMethod method) {
        return new CheckoutRequest(null,
                new NewAddress("Customer", "0900000000", "HCMC", "District 1", "Ward 1", "1 Main Street"),
                method, voucherCode, "Deliver carefully");
    }

    private long user(String clerkId, String email) {
        return jdbc.queryForObject("""
                INSERT INTO users (clerk_user_id, full_name, email)
                VALUES (?, 'Customer', ?) RETURNING id
                """, Long.class, clerkId, email);
    }

    private long cart(long ownerId, long selectedVariantId, int quantity) {
        long id = jdbc.queryForObject("INSERT INTO carts (user_id) VALUES (?) RETURNING id",
                Long.class, ownerId);
        jdbc.update("INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES (?, ?, ?)",
                id, selectedVariantId, quantity);
        return id;
    }

    private long variant(long productId, String sku, int stock, String salePrice, String listPrice) {
        return jdbc.queryForObject("""
                INSERT INTO product_variants (product_id, sku, variant_name, list_price, sale_price, stock_quantity)
                VALUES (?, ?, 'Test Variant', ?, ?, ?) RETURNING id
                """, Long.class, productId, sku, new BigDecimal(listPrice), new BigDecimal(salePrice), stock);
    }

    private static User customer(long id) {
        User user = new User();
        user.setId(id);
        user.setRole(User.Role.CUSTOMER);
        user.setStatus(User.Status.ACTIVE);
        return user;
    }

    private static void assertMoney(String expected, BigDecimal actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual));
    }
}
