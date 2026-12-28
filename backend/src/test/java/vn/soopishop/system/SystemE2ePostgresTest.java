package vn.soopishop.system;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.soopishop.cart.CartDtos.CartResponse;
import vn.soopishop.cart.CartRepository;
import vn.soopishop.cart.CartService;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.dashboard.DashboardDtos.DashboardSummary;
import vn.soopishop.dashboard.DashboardRepository;
import vn.soopishop.dashboard.DashboardService;
import vn.soopishop.inventory.InventoryDtos.InventorySkuPage;
import vn.soopishop.inventory.InventoryDtos.InventoryTransactionPage;
import vn.soopishop.inventory.InventoryRepository;
import vn.soopishop.inventory.InventoryService;
import vn.soopishop.order.CheckoutDtos.CheckoutRequest;
import vn.soopishop.order.CheckoutDtos.NewAddress;
import vn.soopishop.order.CheckoutDtos.PaymentMethod;
import vn.soopishop.order.CheckoutDtos.PricePreview;
import vn.soopishop.order.CheckoutRepository;
import vn.soopishop.order.CheckoutService;
import vn.soopishop.order.OrderDtos.OrderDetail;
import vn.soopishop.order.OrderDtos.Status;
import vn.soopishop.order.OrderRepository;
import vn.soopishop.order.OrderService;
import vn.soopishop.payment.PaymentProperties;
import vn.soopishop.payment.PaymentRepository;
import vn.soopishop.payment.PaymentService;
import vn.soopishop.payment.VnPayGateway;
import vn.soopishop.product.ProductSearchCriteria;
import vn.soopishop.product.ProductSearchDtos.ProductDetailItem;
import vn.soopishop.product.ProductSearchRepository;
import vn.soopishop.product.ProductSearchService;
import vn.soopishop.product.ProductSearchService.SearchResult;
import vn.soopishop.review.ReviewDtos.CreateReviewRequest;
import vn.soopishop.review.ReviewDtos.ReviewEligibilityResponse;
import vn.soopishop.review.ReviewDtos.ReviewResponse;
import vn.soopishop.review.ReviewRepository;
import vn.soopishop.review.ReviewService;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.voucher.VoucherDtos.ApplyVoucherRequest;
import vn.soopishop.voucher.VoucherDtos.ApplyVoucherResponse;
import vn.soopishop.voucher.VoucherRepository;
import vn.soopishop.voucher.VoucherService;

import java.math.BigDecimal;
import java.util.Arrays;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * N1-48 System Test (E2E + Performance SLA QM-PERF-01):
 * Exercises the complete purchase flow (Search -> Detail -> Cart -> Voucher -> Checkout -> Inventory
 * -> Payment -> Order Lifecycle -> Dashboard Revenue -> Verified Review) and verifies search/filter
 * query latency stays within the <= 500ms SLA on PostgreSQL 16 with real Flyway migrations.
 */
@Testcontainers(disabledWithoutDocker = true)
class SystemE2ePostgresTest {

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;

    private JdbcTemplate jdbc;
    private DataSourceTransactionManager txManager;

    private ProductSearchService searchService;
    private CartService cartService;
    private VoucherService voucherService;
    private CheckoutService checkoutService;
    private InventoryService inventoryService;
    private OrderService orderService;
    private DashboardService dashboardService;
    private ReviewService reviewService;

    private long categoryId;
    private long brandId;
    private long productId;
    private long variantId;
    private long voucherId;

    @BeforeAll
    static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }

    @BeforeEach
    void setup() {
        jdbc = new JdbcTemplate(source);
        jdbc.execute("TRUNCATE users, categories, brands RESTART IDENTITY CASCADE");
        JdbcClient client = JdbcClient.create(source);
        txManager = new DataSourceTransactionManager(source);

        long customerId = insertUser("clerk_e2e_customer", "Nguyen E2E", "e2e-cust@soopi.vn", "CUSTOMER");
        long staffId = insertUser("clerk_e2e_staff", "Tran Staff", "e2e-staff@soopi.vn", "STAFF");
        long adminId = insertUser("clerk_e2e_admin", "Le Admin", "e2e-admin@soopi.vn", "ADMIN");

        UserAccountService accounts = mock(UserAccountService.class);
        when(accounts.loadOrProvision("clerk_e2e_customer")).thenReturn(actor(customerId, "clerk_e2e_customer", "Nguyen E2E", User.Role.CUSTOMER));
        when(accounts.loadOrProvision("clerk_e2e_staff")).thenReturn(actor(staffId, "clerk_e2e_staff", "Tran Staff", User.Role.STAFF));
        when(accounts.loadOrProvision("clerk_e2e_admin")).thenReturn(actor(adminId, "clerk_e2e_admin", "Le Admin", User.Role.ADMIN));

        OrderRepository orderRepository = new OrderRepository(jdbc);
        MockEnvironment env = new MockEnvironment();
        env.setActiveProfiles("dev");
        PaymentProperties paymentProps = new PaymentProperties(true, "http://localhost:5173/payment/result",
                new PaymentProperties.VnPay(false, "", "", "", "", "", 15));
        PaymentService paymentService = transactional(new PaymentService(
                orderRepository, new PaymentRepository(jdbc), accounts, paymentProps,
                new VnPayGateway(paymentProps), new ObjectMapper(), env));

        searchService = new ProductSearchService(new ProductSearchRepository(client));
        cartService = transactional(new CartService(new CartRepository(client), accounts));
        voucherService = transactional(new VoucherService(new VoucherRepository(client)));
        checkoutService = transactional(new CheckoutService(new CheckoutRepository(jdbc), accounts, paymentService));
        inventoryService = transactional(new InventoryService(new InventoryRepository(client), accounts));
        orderService = transactional(new OrderService(orderRepository, accounts, paymentService));
        dashboardService = transactional(new DashboardService(new DashboardRepository(client), accounts));
        reviewService = transactional(new ReviewService(new ReviewRepository(client), accounts));

        categoryId = jdbc.queryForObject(
                "INSERT INTO categories(name, slug, is_active) VALUES ('CPU', 'cpu', TRUE) RETURNING id", Long.class);
        brandId = jdbc.queryForObject(
                "INSERT INTO brands(name, slug, is_active) VALUES ('AMD', 'amd', TRUE) RETURNING id", Long.class);
        productId = jdbc.queryForObject("""
                INSERT INTO products(category_id, brand_id, name, slug, status)
                VALUES (?, ?, 'AMD Ryzen 7 7800X3D', 'amd-ryzen-7-7800x3d', 'ACTIVE') RETURNING id
                """, Long.class, categoryId, brandId);
        variantId = jdbc.queryForObject("""
                INSERT INTO product_variants(product_id, sku, variant_name, list_price, sale_price, stock_quantity, low_stock_threshold, is_active)
                VALUES (?, 'AMD-7800X3D-BOX', 'Box', 10500000, 9500000, 10, 3, TRUE) RETURNING id
                """, Long.class, productId);
        voucherId = jdbc.queryForObject("""
                INSERT INTO vouchers(code, name, discount_type, discount_value, max_discount_amount,
                    min_order_value, usage_limit, used_count, per_user_limit, applicable_category_id,
                    start_at, end_at, is_active)
                VALUES ('E2E10', 'Giảm 10% CPU', 'PERCENT', 10, 1000000,
                    5000000, 50, 0, 2, ?, NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 day', TRUE)
                RETURNING id
                """, Long.class, categoryId);
    }

    @Test
    void fullPurchaseLifecycleFromSearchToVerifiedReview() {
        // 1. Search -> Detail
        MultiValueMap<String, String> query = new LinkedMultiValueMap<>();
        query.add("keyword", "7800X3D");
        query.add("inStock", "true");
        SearchResult search = searchService.search(ProductSearchCriteria.from(query));
        assertEquals(1, search.data().items().size());
        assertEquals(productId, search.data().items().get(0).id());

        ProductDetailItem detail = searchService.getProductDetail("amd-ryzen-7-7800x3d");
        assertEquals(1, detail.variants().size());
        assertEquals(variantId, detail.variants().get(0).id());
        assertEquals(10, detail.variants().get(0).stockQuantity());

        // 2. Cart -> Voucher
        CartResponse cart = cartService.addItem("clerk_e2e_customer", variantId, 2);
        assertEquals(2, cart.totalItems());
        assertEquals(0, new BigDecimal("19000000").compareTo(cart.subtotalAmount()));

        ApplyVoucherResponse applied = voucherService.apply("clerk_e2e_customer", new ApplyVoucherRequest("e2e10"));
        assertEquals(0, new BigDecimal("1000000").compareTo(applied.voucherDiscount()));
        assertEquals(0, new BigDecimal("18000000").compareTo(applied.finalTotal()));

        // 3. Checkout preview + placeOrder (including idempotency replay check)
        PricePreview preview = checkoutService.preview("clerk_e2e_customer", "E2E10");
        assertEquals(0, new BigDecimal("18000000").compareTo(preview.finalTotal()));

        CheckoutRequest checkoutReq = new CheckoutRequest(
                null,
                new NewAddress("Nguyen E2E", "0901234567", "TP.HCM", "Thu Duc", "Linh Trung", "123 Vo Van Ngan"),
                PaymentMethod.COD,
                "E2E10",
                "Giao gio hanh chinh"
        );
        String reqHash = "e".repeat(64);
        var placed = checkoutService.placeOrder("clerk_e2e_customer", checkoutReq, "e2e-idem-1", reqHash, "127.0.0.1");
        long orderId = placed.orderId();
        var replayed = checkoutService.placeOrder("clerk_e2e_customer", checkoutReq, "e2e-idem-1", reqHash, "127.0.0.1");
        assertEquals(orderId, replayed.orderId(), "Idempotent replay must return the same orderId without double deduction");

        // 4. Inventory verification (stock deducted once: 10 -> 8, ORDER_DEDUCT logged)
        InventorySkuPage skus = inventoryService.listSkus("clerk_e2e_staff", "AMD-7800X3D-BOX", null, true, null, 0, 10).page();
        assertEquals(1, skus.items().size());
        assertEquals(8, skus.items().get(0).stockQuantity());

        InventoryTransactionPage txs = inventoryService.listTransactions("clerk_e2e_staff", variantId, null, "ORDER_DEDUCT", 0, 10);
        assertEquals(1, txs.items().size());
        assertEquals(-2, txs.items().get(0).quantityChange());

        // 5. Review must be blocked before order reaches COMPLETED
        ReviewEligibilityResponse beforeComplete = reviewService.eligibility("clerk_e2e_customer", productId);
        assertFalse(beforeComplete.canReview());
        BusinessException blocked = assertThrows(BusinessException.class, () ->
                reviewService.createReview("clerk_e2e_customer", productId, new CreateReviewRequest(orderId, 5, "Som qua")));
        assertEquals(ErrorCode.REV_NOT_VERIFIED_PURCHASE, blocked.code());

        // 6. Order lifecycle transitions (PENDING -> CONFIRMED -> PROCESSING -> SHIPPING -> COMPLETED)
        orderService.transition("clerk_e2e_staff", orderId, Status.CONFIRMED, "Xac nhan don");
        orderService.transition("clerk_e2e_staff", orderId, Status.PROCESSING, "Dong goi san pham");
        orderService.transition("clerk_e2e_staff", orderId, Status.SHIPPING, "Ban giao don vi van chuyen");
        OrderDetail completed = orderService.transition("clerk_e2e_staff", orderId, Status.COMPLETED, "Giao thanh cong");
        assertEquals(Status.COMPLETED, completed.status());
        assertEquals("PAID", completed.paymentStatus());

        // 7. Dashboard revenue reflects COMPLETED order only (BR-OMS-02)
        DashboardSummary summary = dashboardService.summary("clerk_e2e_admin", null, null, 5, 5);
        assertEquals(0, new BigDecimal("18000000").compareTo(summary.totalRevenue()));

        // 8. Verified Review now succeeds & updates product rating summary
        ReviewEligibilityResponse afterComplete = reviewService.eligibility("clerk_e2e_customer", productId);
        assertTrue(afterComplete.canReview());
        ReviewResponse review = reviewService.createReview(
                "clerk_e2e_customer", productId, new CreateReviewRequest(orderId, 5, "CPU chay cuc mat va nhanh"));
        assertTrue(review.isVerifiedPurchase());
        assertEquals(5, review.rating());

        ProductDetailItem updatedDetail = searchService.getProductDetail(String.valueOf(productId));
        assertEquals(1, updatedDetail.reviewCount());
        assertEquals(0, new BigDecimal("5.00").compareTo(updatedDetail.avgRating()));
    }

    @Test
    void cancelPendingOrderRestoresStockAndVoucherAndKeepsReviewBlocked() {
        cartService.addItem("clerk_e2e_customer", variantId, 2);
        CheckoutRequest checkoutReq = new CheckoutRequest(
                null,
                new NewAddress("Nguyen E2E", "0901234567", "TP.HCM", "Thu Duc", "Linh Trung", "123 Vo Van Ngan"),
                PaymentMethod.COD,
                "E2E10",
                null
        );
        long orderId = checkoutService.placeOrder("clerk_e2e_customer", checkoutReq, "e2e-cancel-1", "c".repeat(64), "127.0.0.1").orderId();

        assertEquals(8, jdbc.queryForObject("SELECT stock_quantity FROM product_variants WHERE id = ?", Integer.class, variantId));
        assertEquals(1, jdbc.queryForObject("SELECT used_count FROM vouchers WHERE id = ?", Integer.class, voucherId));

        OrderDetail cancelled = orderService.cancelCustomerOrder("clerk_e2e_customer", orderId, "Doi y mua mau khac");
        assertEquals(Status.CANCELLED, cancelled.status());

        assertEquals(10, jdbc.queryForObject("SELECT stock_quantity FROM product_variants WHERE id = ?", Integer.class, variantId));
        assertEquals(0, jdbc.queryForObject("SELECT used_count FROM vouchers WHERE id = ?", Integer.class, voucherId));

        InventoryTransactionPage restoreTxs = inventoryService.listTransactions("clerk_e2e_staff", variantId, null, "ORDER_CANCEL_RESTOCK", 0, 10);
        assertEquals(1, restoreTxs.items().size());
        assertEquals(2, restoreTxs.items().get(0).quantityChange());

        DashboardSummary summary = dashboardService.summary("clerk_e2e_admin", null, null, 5, 5);
        assertEquals(0, BigDecimal.ZERO.compareTo(summary.totalRevenue()));

        BusinessException blocked = assertThrows(BusinessException.class, () ->
                reviewService.createReview("clerk_e2e_customer", productId, new CreateReviewRequest(orderId, 4, "Khong mua nua")));
        assertEquals(ErrorCode.REV_NOT_VERIFIED_PURCHASE, blocked.code());
    }

    @Test
    void searchFilterAndDetailMeet500msPerformanceSla() {
        // Seed 200 additional products (400 SKUs) to benchmark realistic catalog queries with pg_trgm & indexes
        long gpuCat = jdbc.queryForObject(
                "INSERT INTO categories(name, slug, is_active) VALUES ('VGA', 'vga', TRUE) RETURNING id", Long.class);
        long nvidiaBrand = jdbc.queryForObject(
                "INSERT INTO brands(name, slug, is_active) VALUES ('NVIDIA', 'nvidia', TRUE) RETURNING id", Long.class);

        for (int i = 1; i <= 200; i++) {
            long cat = (i % 2 == 0) ? gpuCat : categoryId;
            long br = (i % 2 == 0) ? nvidiaBrand : brandId;
            String name = (i % 2 == 0) ? ("RTX 4070 Super OC Edition " + i) : ("AMD Ryzen 9 Performance " + i);
            String slug = "perf-prod-" + i;
            long pid = jdbc.queryForObject("""
                    INSERT INTO products(category_id, brand_id, name, slug, status)
                    VALUES (?, ?, ?, ?, 'ACTIVE') RETURNING id
                    """, Long.class, cat, br, name, slug);
            jdbc.update("""
                    INSERT INTO product_variants(product_id, sku, variant_name, list_price, sale_price, stock_quantity, is_active)
                    VALUES (?, ?, 'Standard', ?, ?, ?, TRUE), (?, ?, 'Pro', ?, ?, ?, TRUE)
                    """,
                    pid, "SKU-STD-" + i, 5000000 + i * 50000L, 4800000 + i * 50000L, 5 + (i % 10),
                    pid, "SKU-PRO-" + i, 6000000 + i * 50000L, 5700000 + i * 50000L, 3 + (i % 7));
        }

        MultiValueMap<String, String> searchParams = new LinkedMultiValueMap<>();
        searchParams.add("keyword", "RTX 4070");
        searchParams.add("categoryId", String.valueOf(gpuCat));
        searchParams.add("brandIds", String.valueOf(nvidiaBrand));
        searchParams.add("inStock", "true");
        searchParams.add("sort", "salePrice,asc");
        searchParams.add("size", "20");

        // Warm up JIT & PostgreSQL query planner
        ProductSearchCriteria perfCriteria = ProductSearchCriteria.from(searchParams);
        for (int i = 0; i < 5; i++) {
            assertFalse(searchService.search(perfCriteria).data().items().isEmpty());
            assertNotNull(searchService.getProductDetail("perf-prod-100"));
        }

        int iterations = 25;
        long[] searchMs = new long[iterations];
        long[] detailMs = new long[iterations];
        for (int i = 0; i < iterations; i++) {
            long t0 = System.nanoTime();
            SearchResult res = searchService.search(perfCriteria);
            searchMs[i] = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t0);
            assertEquals(100, res.meta().totalElements());

            long t1 = System.nanoTime();
            ProductDetailItem d = searchService.getProductDetail("perf-prod-100");
            detailMs[i] = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t1);
            assertEquals(2, d.variants().size());
        }

        Arrays.sort(searchMs);
        Arrays.sort(detailMs);
        long searchP95 = searchMs[(int) Math.ceil(iterations * 0.95) - 1];
        long detailP95 = detailMs[(int) Math.ceil(iterations * 0.95) - 1];

        System.out.printf("QM-PERF-01 Search+Filter (201 products / 401 SKUs): min=%dms p50=%dms p95=%dms max=%dms%n",
                searchMs[0], searchMs[iterations / 2], searchP95, searchMs[iterations - 1]);
        System.out.printf("QM-PERF-01 Product Detail: min=%dms p50=%dms p95=%dms max=%dms%n",
                detailMs[0], detailMs[iterations / 2], detailP95, detailMs[iterations - 1]);

        assertTrue(searchP95 <= 500, "Search+filter p95 latency exceeded 500ms SLA: " + searchP95 + "ms");
        assertTrue(detailP95 <= 500, "Product detail p95 latency exceeded 500ms SLA: " + detailP95 + "ms");
    }

    @SuppressWarnings("unchecked")
    private <T> T transactional(T target) {
        ProxyFactory pf = new ProxyFactory(target);
        pf.addAdvice(new TransactionInterceptor(txManager, new AnnotationTransactionAttributeSource()));
        return (T) pf.getProxy();
    }

    private long insertUser(String clerkId, String fullName, String email, String role) {
        return jdbc.queryForObject("""
                INSERT INTO users(clerk_user_id, full_name, email, role, status)
                VALUES (?, ?, ?, ?, 'ACTIVE') RETURNING id
                """, Long.class, clerkId, fullName, email, role);
    }

    private static User actor(long id, String clerkId, String fullName, User.Role role) {
        User u = new User();
        u.setId(id);
        u.setClerkUserId(clerkId);
        u.setFullName(fullName);
        u.setEmail(clerkId + "@soopi.vn");
        u.setRole(role);
        u.setStatus(User.Status.ACTIVE);
        return u;
    }
}
