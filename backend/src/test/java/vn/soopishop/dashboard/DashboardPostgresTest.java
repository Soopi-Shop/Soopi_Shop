package vn.soopishop.dashboard;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.soopishop.dashboard.DashboardDtos.DashboardSummary;
import vn.soopishop.dashboard.DashboardDtos.LowStockVariant;
import vn.soopishop.dashboard.DashboardDtos.StatusCount;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Runs real Dashboard SQL against PostgreSQL 16 with the Flyway schema (verifies BR-OMS-02, completion timing & REPEATABLE READ). */
@Testcontainers(disabledWithoutDocker = true)
class DashboardPostgresTest {

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;

    JdbcTemplate jdbc;
    JdbcClient client;
    DataSourceTransactionManager transactions;
    UserAccountService accounts;
    DashboardService service;
    long customerId;
    long staffId;
    long cpuProd, gpuProd, hiddenProd;
    long ryzenSku, rtxSku, oosSku, healthySku, inactiveSku, hiddenProdSku;

    @BeforeAll
    static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }

    @BeforeEach
    void seed() {
        jdbc = new JdbcTemplate(source);
        jdbc.execute("TRUNCATE users, categories, brands RESTART IDENTITY CASCADE");
        client = JdbcClient.create(source);
        transactions = new DataSourceTransactionManager(source);

        customerId = insertUser("clerk_cust", "Customer", "cust@soopi.vn", "CUSTOMER");
        staffId = insertUser("clerk_staff", "Staff", "staff@soopi.vn", "STAFF");
        long adminId = insertUser("clerk_admin", "Admin", "admin@soopi.vn", "ADMIN");

        accounts = mock(UserAccountService.class);
        when(accounts.loadOrProvision("clerk_admin")).thenReturn(user(adminId, User.Role.ADMIN));
        when(accounts.loadOrProvision("clerk_staff")).thenReturn(user(staffId, User.Role.STAFF));

        service = proxy(new DashboardService(new DashboardRepository(client), accounts));

        long cpuCat = jdbc.queryForObject("INSERT INTO categories(name, slug, is_active) VALUES ('CPU', 'cpu', TRUE) RETURNING id", Long.class);
        long hiddenCat = jdbc.queryForObject("INSERT INTO categories(name, slug, is_active) VALUES ('Old', 'old', FALSE) RETURNING id", Long.class);
        long amdBrand = jdbc.queryForObject("INSERT INTO brands(name, slug, is_active) VALUES ('AMD', 'amd', TRUE) RETURNING id", Long.class);

        cpuProd = insertProduct(cpuCat, amdBrand, "AMD Ryzen 7 7800X3D", "ryzen-7800x3d", "ACTIVE");
        gpuProd = insertProduct(cpuCat, amdBrand, "RX 7800 XT", "rx-7800-xt", "OUT_OF_STOCK");
        hiddenProd = insertProduct(cpuCat, amdBrand, "Hidden CPU", "hidden-cpu", "INACTIVE");
        long hiddenCatProd = insertProduct(hiddenCat, amdBrand, "Hidden Cat CPU", "hidden-cat-cpu", "ACTIVE");

        ryzenSku = insertVariant(cpuProd, "AMD-7800X3D", "Box", "10990000", "9890000", 3, 5, true);
        healthySku = insertVariant(cpuProd, "AMD-7800X3D-TRAY", "Tray", "9500000", "9000000", 20, 5, true);
        rtxSku = insertVariant(gpuProd, "RX-7800XT", "16GB", "14000000", "13500000", 2, 5, true);
        oosSku = insertVariant(gpuProd, "RX-7800XT-OC", "OC 16GB", "15000000", "14500000", 0, 5, true);
        inactiveSku = insertVariant(cpuProd, "AMD-INACTIVE", "Old", "5000000", "4500000", 1, 5, false);
        hiddenProdSku = insertVariant(hiddenProd, "HID-PROD", "Box", "5000000", "4500000", 1, 5, true);
        insertVariant(hiddenCatProd, "HID-CAT", "Box", "5000000", "4500000", 1, 5, true);
    }

    @Test
    void revenueAndTopSellingStrictlyCountOnlyCompletedOrdersPerBrOms02() {
        // Two COMPLETED orders on different dates
        long completed1 = insertOrder("ORD-001", "COMPLETED", "PAID", "19780000", "2026-12-01T10:00:00Z");
        insertOrderItem(completed1, cpuProd, ryzenSku, "AMD Ryzen 7 7800X3D", "Box", "AMD-7800X3D", "9890000", 2, "19780000");

        long completed2 = insertOrder("ORD-002", "COMPLETED", "PAID", "13500000", "2026-12-03T15:30:00Z");
        insertOrderItem(completed2, gpuProd, rtxSku, "RX 7800 XT", "16GB", "RX-7800XT", "13500000", 1, "13500000");

        // Non-COMPLETED orders across remaining statuses (must NEVER enter revenue or top-selling!)
        long pending = insertOrder("ORD-003", "PENDING", "UNPAID", "90000000", "2026-12-03T16:00:00Z");
        insertOrderItem(pending, cpuProd, healthySku, "AMD Ryzen 7 7800X3D", "Tray", "AMD-7800X3D-TRAY", "9000000", 10, "90000000");

        insertOrder("ORD-004", "CONFIRMED", "PAID", "20000000", "2026-12-04T09:00:00Z");
        insertOrder("ORD-005", "PROCESSING", "PAID", "20000000", "2026-12-04T10:00:00Z");
        insertOrder("ORD-006", "SHIPPING", "PAID", "20000000", "2026-12-04T11:00:00Z");
        long cancelled = insertOrder("ORD-007", "CANCELLED", "REFUNDED", "50000000", "2026-12-04T12:00:00Z");
        insertOrderItem(cancelled, cpuProd, healthySku, "AMD Ryzen 7 7800X3D", "Tray", "AMD-7800X3D-TRAY", "9000000", 5, "45000000");

        DashboardSummary summary = service.summary("clerk_admin", null, null, 5, 10);

        // BR-OMS-02: only completed1 (19.78M) + completed2 (13.50M) = 33.28M
        assertEquals(0, new BigDecimal("33280000.00").compareTo(summary.totalRevenue()));
        assertEquals(2L, summary.completedOrders());
        assertEquals(7L, summary.totalOrders());
        assertEquals(0, new BigDecimal("16640000.00").compareTo(summary.averageOrderValue()));
        assertFalse(summary.readOnly());

        Map<String, Long> byStatus = summary.ordersByStatus().stream()
                .collect(Collectors.toMap(StatusCount::status, StatusCount::count));
        assertEquals(Map.of(
                "PENDING", 1L, "CONFIRMED", 1L, "PROCESSING", 1L,
                "SHIPPING", 1L, "COMPLETED", 2L, "CANCELLED", 1L), byStatus);

        assertEquals(2, summary.revenueByDate().size());
        assertEquals(LocalDate.of(2026, 12, 1), summary.revenueByDate().get(0).date());
        assertEquals(0, new BigDecimal("19780000.00").compareTo(summary.revenueByDate().get(0).revenue()));
        assertEquals(LocalDate.of(2026, 12, 3), summary.revenueByDate().get(1).date());
        assertEquals(0, new BigDecimal("13500000.00").compareTo(summary.revenueByDate().get(1).revenue()));

        // Top-selling strictly excludes PENDING/CANCELLED healthySku (15 units) and orders by COMPLETED qty DESC
        assertEquals(2, summary.topSellingProducts().size());
        assertEquals(ryzenSku, summary.topSellingProducts().get(0).variantId());
        assertEquals(2L, summary.topSellingProducts().get(0).totalQuantitySold());
        assertEquals(rtxSku, summary.topSellingProducts().get(1).variantId());
        assertEquals(1L, summary.topSellingProducts().get(1).totalQuantitySold());
    }

    @Test
    void dateFilterScopesOrdersAndLowStockExcludesInactiveOrHiddenCatalog() {
        long d1 = insertOrder("ORD-D1", "COMPLETED", "PAID", "10000000", "2026-11-20T10:00:00Z");
        insertOrderItem(d1, cpuProd, ryzenSku, "AMD Ryzen 7 7800X3D", "Box", "AMD-7800X3D", "10000000", 1, "10000000");

        long d2 = insertOrder("ORD-D2", "COMPLETED", "PAID", "15000000", "2026-12-05T10:00:00Z");
        insertOrderItem(d2, gpuProd, rtxSku, "RX 7800 XT", "16GB", "RX-7800XT", "15000000", 1, "15000000");

        DashboardSummary decOnly = service.summary("clerk_staff",
                LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 6), 5, 2);

        assertTrue(decOnly.readOnly());
        assertEquals(0, new BigDecimal("15000000.00").compareTo(decOnly.totalRevenue()));
        assertEquals(1L, decOnly.completedOrders());
        assertEquals(1, decOnly.topSellingProducts().size());
        assertEquals(rtxSku, decOnly.topSellingProducts().get(0).variantId());

        // Active sellable low-stock SKUs are oosSku (0), rtxSku (2), ryzenSku (3) -> totalCount = 3, top 2 returned in stock ASC order
        // healthySku (20), inactiveSku, hiddenProdSku, and hiddenCatProd SKU are excluded.
        assertEquals(3L, decOnly.lowStockTotalCount());
        assertEquals(List.of(oosSku, rtxSku),
                decOnly.lowStockVariants().stream().map(LowStockVariant::variantId).toList());
        assertFalse(decOnly.lowStockVariants().stream().anyMatch(v ->
                v.variantId() == inactiveSku || v.variantId() == hiddenProdSku || v.variantId() == healthySku));
    }

    @Test
    void realizedRevenueUsesCompletionHistoryTimestampAndFallsBackForLegacyOrders() {
        // Order created Nov 30 (22:00 VN), transitioned to COMPLETED on Dec 2 (updated_at touched later on Dec 5):
        // Must count in Dec 2 (completion time), NOT Nov 30 (created_at) and NOT Dec 5 (updated_at).
        long crossMonth = insertOrderWithTimestamps("ORD-NOV-TO-DEC", "COMPLETED", "PAID", "15000000",
                "2026-11-30T15:00:00Z", "2026-12-05T10:00:00Z");
        insertOrderItem(crossMonth, gpuProd, rtxSku, "RX 7800 XT", "16GB", "RX-7800XT", "15000000", 1, "15000000");
        insertStatusHistory(crossMonth, "PENDING", "CONFIRMED", "2026-11-30T15:30:00Z");
        insertStatusHistory(crossMonth, "SHIPPING", "COMPLETED", "2026-12-02T09:00:00Z");

        // Legacy COMPLETED order without order_status_history: falls back to orders.updated_at (Nov 29).
        long legacy = insertOrderWithTimestamps("ORD-LEGACY", "COMPLETED", "PAID", "9890000",
                "2026-11-28T08:00:00Z", "2026-11-29T11:00:00Z");
        insertOrderItem(legacy, cpuProd, ryzenSku, "AMD Ryzen 7 7800X3D", "Box", "AMD-7800X3D", "9890000", 1, "9890000");

        // Order with duplicate COMPLETED history rows must be counted once using the latest transition (Dec 4).
        long multiHistory = insertOrderWithTimestamps("ORD-MULTI-HIST", "COMPLETED", "PAID", "13500000",
                "2026-12-01T08:00:00Z", "2026-12-04T12:00:00Z");
        insertOrderItem(multiHistory, cpuProd, healthySku, "AMD Ryzen 7 7800X3D", "Tray", "AMD-7800X3D-TRAY", "13500000", 1, "13500000");
        insertStatusHistory(multiHistory, "SHIPPING", "COMPLETED", "2026-12-03T10:00:00Z");
        insertStatusHistory(multiHistory, "SHIPPING", "COMPLETED", "2026-12-04T10:00:00Z");

        DashboardSummary nov = service.summary("clerk_admin",
                LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 30), 5, 10);
        // Realized revenue (by completion date): only legacy (Nov 29), NOT crossMonth (completed Dec 2).
        assertEquals(0, new BigDecimal("9890000.00").compareTo(nov.totalRevenue()));
        assertEquals(1L, nov.completedOrders());
        // Created-order cohort (by created_at): both crossMonth (Nov 30) and legacy (Nov 28) belong to November.
        assertEquals(2L, nov.totalOrders());
        assertEquals(2L, statusCount(nov, "COMPLETED"));
        assertEquals(1, nov.revenueByDate().size());
        assertEquals(LocalDate.of(2026, 11, 29), nov.revenueByDate().getFirst().date());
        assertEquals(0, new BigDecimal("9890000.00").compareTo(nov.revenueByDate().getFirst().revenue()));
        assertEquals(List.of(ryzenSku), nov.topSellingProducts().stream().map(DashboardDtos.TopSellingItem::variantId).toList());

        DashboardSummary dec = service.summary("clerk_admin",
                LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31), 5, 10);
        // Realized revenue (by completion date): crossMonth (Dec 2) + multiHistory (Dec 4).
        assertEquals(0, new BigDecimal("28500000.00").compareTo(dec.totalRevenue()));
        assertEquals(2L, dec.completedOrders());
        // Created-order cohort (by created_at): only multiHistory (created Dec 1).
        assertEquals(1L, dec.totalOrders());
        assertEquals(1L, statusCount(dec, "COMPLETED"));
        assertEquals(2, dec.revenueByDate().size());
        assertEquals(LocalDate.of(2026, 12, 2), dec.revenueByDate().get(0).date());
        assertEquals(0, new BigDecimal("15000000.00").compareTo(dec.revenueByDate().get(0).revenue()));
        assertEquals(LocalDate.of(2026, 12, 4), dec.revenueByDate().get(1).date());
        assertEquals(0, new BigDecimal("13500000.00").compareTo(dec.revenueByDate().get(1).revenue()));
        assertEquals(List.of(rtxSku, healthySku),
                dec.topSellingProducts().stream().map(DashboardDtos.TopSellingItem::variantId).toList());
    }

    @Test
    void completingPreviousMonthOrderDoesNotShiftCreatedOrderTotalsAcrossMonths() {
        // An order created Nov 30 starts in SHIPPING: Nov totalOrders = 1, Dec totalOrders = 0.
        long novOrder = insertOrder("ORD-NOV-SHIP", "SHIPPING", "PAID", "15000000", "2026-11-30T10:00:00Z");
        insertOrderItem(novOrder, gpuProd, rtxSku, "RX 7800 XT", "16GB", "RX-7800XT", "15000000", 1, "15000000");

        DashboardSummary novBefore = service.summary("clerk_admin",
                LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 30), 5, 10);
        DashboardSummary decBefore = service.summary("clerk_admin",
                LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31), 5, 10);
        assertEquals(1L, novBefore.totalOrders());
        assertEquals(1L, statusCount(novBefore, "SHIPPING"));
        assertEquals(0L, novBefore.completedOrders());
        assertEquals(0L, decBefore.totalOrders());
        assertEquals(0L, decBefore.completedOrders());

        // Complete the order on Dec 2: realized revenue enters Dec, while created-order totals stay stable (Nov=1, Dec=0).
        jdbc.update("UPDATE orders SET status = 'COMPLETED', updated_at = '2026-12-02T09:00:00Z'::timestamptz WHERE id = ?",
                novOrder);
        insertStatusHistory(novOrder, "SHIPPING", "COMPLETED", "2026-12-02T09:00:00Z");

        DashboardSummary novAfter = service.summary("clerk_admin",
                LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 30), 5, 10);
        DashboardSummary decAfter = service.summary("clerk_admin",
                LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31), 5, 10);

        assertEquals(1L, novAfter.totalOrders());
        assertEquals(1L, statusCount(novAfter, "COMPLETED"));
        assertEquals(0L, statusCount(novAfter, "SHIPPING"));
        assertEquals(0L, novAfter.completedOrders());
        assertEquals(0, BigDecimal.ZERO.compareTo(novAfter.totalRevenue()));

        assertEquals(0L, decAfter.totalOrders());
        assertEquals(0L, statusCount(decAfter, "COMPLETED"));
        assertEquals(1L, decAfter.completedOrders());
        assertEquals(0, new BigDecimal("15000000.00").compareTo(decAfter.totalRevenue()));
        assertEquals(1, decAfter.revenueByDate().size());
        assertEquals(LocalDate.of(2026, 12, 2), decAfter.revenueByDate().getFirst().date());
    }

    @Test
    void vietnamTimezoneGroupsLateUtcCompletionIntoNextLocalDay() {
        // 2026-12-01T16:59:59Z = 2026-12-01T23:59:59+07:00 -> belongs to 2026-12-01 (Asia/Ho_Chi_Minh)
        long beforeMidnightVn = insertOrderWithTimestamps("ORD-VN-DEC1", "COMPLETED", "PAID", "9890000",
                "2026-12-01T16:00:00Z", "2026-12-01T16:59:59Z");
        insertOrderItem(beforeMidnightVn, cpuProd, ryzenSku, "AMD Ryzen 7 7800X3D", "Box", "AMD-7800X3D", "9890000", 1, "9890000");
        insertStatusHistory(beforeMidnightVn, "SHIPPING", "COMPLETED", "2026-12-01T16:59:59Z");

        // 2026-12-01T18:00:00Z = 2026-12-02T01:00:00+07:00 -> belongs to 2026-12-02 in both filter and revenueByDate
        long afterMidnightVn = insertOrderWithTimestamps("ORD-VN-DEC2", "COMPLETED", "PAID", "15000000",
                "2026-12-01T17:30:00Z", "2026-12-01T18:00:00Z");
        insertOrderItem(afterMidnightVn, gpuProd, rtxSku, "RX 7800 XT", "16GB", "RX-7800XT", "15000000", 1, "15000000");
        insertStatusHistory(afterMidnightVn, "SHIPPING", "COMPLETED", "2026-12-01T18:00:00Z");

        DashboardSummary dec1 = service.summary("clerk_admin",
                LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 1), 5, 10);
        assertEquals(0, new BigDecimal("9890000.00").compareTo(dec1.totalRevenue()));
        assertEquals(1L, dec1.completedOrders());
        assertEquals(1L, dec1.totalOrders());
        assertEquals(1, dec1.revenueByDate().size());
        assertEquals(LocalDate.of(2026, 12, 1), dec1.revenueByDate().getFirst().date());
        assertEquals(0, new BigDecimal("9890000.00").compareTo(dec1.revenueByDate().getFirst().revenue()));

        DashboardSummary dec2 = service.summary("clerk_admin",
                LocalDate.of(2026, 12, 2), LocalDate.of(2026, 12, 2), 5, 10);
        assertEquals(0, new BigDecimal("15000000.00").compareTo(dec2.totalRevenue()));
        assertEquals(1L, dec2.completedOrders());
        assertEquals(1L, dec2.totalOrders());
        assertEquals(1, dec2.revenueByDate().size());
        assertEquals(LocalDate.of(2026, 12, 2), dec2.revenueByDate().getFirst().date());
        assertEquals(0, new BigDecimal("15000000.00").compareTo(dec2.revenueByDate().getFirst().revenue()));
        assertEquals(1L, dec2.revenueByDate().getFirst().completedOrders());

        DashboardSummary all = service.summary("clerk_admin", null, null, 5, 10);
        assertEquals(2, all.revenueByDate().size());
        assertEquals(LocalDate.of(2026, 12, 1), all.revenueByDate().get(0).date());
        assertEquals(0, new BigDecimal("9890000.00").compareTo(all.revenueByDate().get(0).revenue()));
        assertEquals(LocalDate.of(2026, 12, 2), all.revenueByDate().get(1).date());
        assertEquals(0, new BigDecimal("15000000.00").compareTo(all.revenueByDate().get(1).revenue()));
    }

    @Test
    void summaryUsesSingleRepeatableReadSnapshotWhenOrderCompletesMidRequest() {
        long shippingOrder = insertOrder("ORD-RACE", "SHIPPING", "PAID", "15000000", "2026-12-02T08:00:00Z");
        insertOrderItem(shippingOrder, gpuProd, rtxSku, "RX 7800 XT", "16GB", "RX-7800XT", "15000000", 1, "15000000");

        var executor = Executors.newSingleThreadExecutor();
        var transitioned = new AtomicBoolean();
        JdbcClient observed = sql -> {
            // Trigger a concurrent SHIPPING -> COMPLETED commit right after completedRevenueTotals runs
            // and right before orderCountsByStatus executes.
            if (sql.contains("GROUP BY o.status") && transitioned.compareAndSet(false, true)) {
                try {
                    executor.submit(() -> {
                        jdbc.update("UPDATE orders SET status = 'COMPLETED', updated_at = '2026-12-02T12:00:00Z'::timestamptz WHERE id = ?",
                                shippingOrder);
                        insertStatusHistory(shippingOrder, "SHIPPING", "COMPLETED", "2026-12-02T12:00:00Z");
                    }).get(10, TimeUnit.SECONDS);
                } catch (Exception ex) {
                    throw new AssertionError(ex);
                }
            }
            return client.sql(sql);
        };
        DashboardService snapshotService = proxy(new DashboardService(new DashboardRepository(observed), accounts));
        try {
            DashboardSummary duringTransition = snapshotService.summary("clerk_admin",
                    LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31), 5, 10);
            assertTrue(transitioned.get());
            assertEquals(0L, duringTransition.completedOrders());
            assertEquals(0, BigDecimal.ZERO.compareTo(duringTransition.totalRevenue()));
            assertEquals(0L, statusCount(duringTransition, "COMPLETED"));
            assertEquals(1L, statusCount(duringTransition, "SHIPPING"));
            assertTrue(duringTransition.revenueByDate().isEmpty());
            assertTrue(duringTransition.topSellingProducts().isEmpty());

            DashboardSummary afterTransition = service.summary("clerk_admin",
                    LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31), 5, 10);
            assertEquals(1L, afterTransition.completedOrders());
            assertEquals(0, new BigDecimal("15000000.00").compareTo(afterTransition.totalRevenue()));
            assertEquals(1L, statusCount(afterTransition, "COMPLETED"));
            assertEquals(0L, statusCount(afterTransition, "SHIPPING"));
            assertEquals(1, afterTransition.revenueByDate().size());
            assertEquals(LocalDate.of(2026, 12, 2), afterTransition.revenueByDate().getFirst().date());
        } finally {
            executor.shutdownNow();
        }
    }

    @SuppressWarnings("unchecked")
    private <T> T proxy(T target) {
        var advice = new TransactionInterceptor();
        advice.setTransactionManager(transactions);
        advice.setTransactionAttributeSource(new AnnotationTransactionAttributeSource());
        var factory = new ProxyFactory(target);
        factory.setProxyTargetClass(true);
        factory.addAdvice(advice);
        return (T) factory.getProxy();
    }

    private static long statusCount(DashboardSummary summary, String status) {
        return summary.ordersByStatus().stream()
                .filter(s -> s.status().equals(status))
                .findFirst()
                .orElseThrow()
                .count();
    }

    private long insertOrderWithTimestamps(String code, String status, String paymentStatus, String finalTotal,
                                           String createdAtIso, String updatedAtIso) {
        return jdbc.queryForObject("""
                INSERT INTO orders(order_code, user_id, status, payment_method, payment_status,
                                   recipient_name, recipient_phone, shipping_address,
                                   subtotal_amount, voucher_discount, shipping_fee, final_total, created_at, updated_at)
                VALUES (?, ?, ?, 'COD', ?, 'Khach hang', '0901234567', 'HCM',
                        ?::numeric, 0, 0, ?::numeric, ?::timestamptz, ?::timestamptz)
                RETURNING id
                """, Long.class, code, customerId, status, paymentStatus, finalTotal, finalTotal, createdAtIso, updatedAtIso);
    }

    private void insertStatusHistory(long orderId, String fromStatus, String toStatus, String changedAtIso) {
        jdbc.update("""
                INSERT INTO order_status_history(order_id, from_status, to_status, changed_by, changed_at)
                VALUES (?, ?, ?, ?, ?::timestamptz)
                """, orderId, fromStatus, toStatus, staffId, changedAtIso);
    }

    private long insertUser(String clerkId, String name, String email, String role) {
        return jdbc.queryForObject("""
                INSERT INTO users(clerk_user_id, full_name, email, role, status)
                VALUES (?, ?, ?, ?, 'ACTIVE') RETURNING id
                """, Long.class, clerkId, name, email, role);
    }

    private long insertProduct(long catId, long brandId, String name, String slug, String status) {
        return jdbc.queryForObject("""
                INSERT INTO products(category_id, brand_id, name, slug, status)
                VALUES (?, ?, ?, ?, ?) RETURNING id
                """, Long.class, catId, brandId, name, slug, status);
    }

    private long insertVariant(long productId, String sku, String name, String listPrice, String salePrice,
                               int stock, int threshold, boolean active) {
        return jdbc.queryForObject("""
                INSERT INTO product_variants(product_id, sku, variant_name, list_price, sale_price, stock_quantity, low_stock_threshold, is_active)
                VALUES (?, ?, ?, ?::numeric, ?::numeric, ?, ?, ?) RETURNING id
                """, Long.class, productId, sku, name, listPrice, salePrice, stock, threshold, active);
    }

    private long insertOrder(String code, String status, String paymentStatus, String finalTotal, String createdAtIso) {
        return jdbc.queryForObject("""
                INSERT INTO orders(order_code, user_id, status, payment_method, payment_status,
                                   recipient_name, recipient_phone, shipping_address,
                                   subtotal_amount, voucher_discount, shipping_fee, final_total, created_at, updated_at)
                VALUES (?, ?, ?, 'COD', ?, 'Khach hang', '0901234567', 'HCM',
                        ?::numeric, 0, 0, ?::numeric, ?::timestamptz, ?::timestamptz)
                RETURNING id
                """, Long.class, code, customerId, status, paymentStatus, finalTotal, finalTotal, createdAtIso, createdAtIso);
    }

    private void insertOrderItem(long orderId, long productId, long variantId, String prodName, String varName,
                                 String sku, String unitPrice, int qty, String lineSubtotal) {
        jdbc.update("""
                INSERT INTO order_items(order_id, product_id, variant_id, product_name_snapshot, variant_name_snapshot,
                                        sku_snapshot, list_price_snapshot, unit_price_snapshot, quantity, line_subtotal)
                VALUES (?, ?, ?, ?, ?, ?, ?::numeric, ?::numeric, ?, ?::numeric)
                """, orderId, productId, variantId, prodName, varName, sku, unitPrice, unitPrice, qty, lineSubtotal);
    }

    private static User user(long id, User.Role role) {
        User u = new User();
        u.setId(id);
        u.setRole(role);
        u.setStatus(User.Status.ACTIVE);
        return u;
    }
}
