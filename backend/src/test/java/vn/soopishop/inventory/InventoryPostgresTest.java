package vn.soopishop.inventory;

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
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.inventory.InventoryDtos.InventorySkuPage;
import vn.soopishop.inventory.InventoryDtos.InventoryTransactionPage;
import vn.soopishop.inventory.InventoryDtos.StockAdjustmentRequest;
import vn.soopishop.inventory.InventoryDtos.StockInRequest;
import vn.soopishop.inventory.InventoryDtos.StockMutationResult;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Runs real Inventory SQL & row locking against PostgreSQL 16 with Flyway schema (verifies BR-INV-01, BR-INV-02, QM-QUAL-04). */
@Testcontainers(disabledWithoutDocker = true)
class InventoryPostgresTest {

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;

    JdbcTemplate jdbc;
    JdbcClient client;
    DataSourceTransactionManager transactions;
    UserAccountService accounts;
    InventoryService service;
    long staffId;
    long catId;
    long brandId;
    long oosVariantId;
    long lowVariantId;
    long healthyVariantId;
    long activeProdId;

    @BeforeAll
    static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }

    @BeforeEach
    void setup() {
        jdbc = new JdbcTemplate(source);
        client = JdbcClient.create(source);
        transactions = new DataSourceTransactionManager(source);
        accounts = mock(UserAccountService.class);

        InventoryService target = new InventoryService(new InventoryRepository(client), accounts);
        ProxyFactory pf = new ProxyFactory(target);
        pf.addAdvice(new TransactionInterceptor(transactions, new AnnotationTransactionAttributeSource()));
        service = (InventoryService) pf.getProxy();

        jdbc.execute("TRUNCATE users, categories, brands RESTART IDENTITY CASCADE");

        staffId = jdbc.queryForObject("""
                INSERT INTO users (clerk_user_id, email, full_name, role, status)
                VALUES ('user_staff', 'staff@soopi.vn', 'Kho Staff', 'STAFF', 'ACTIVE')
                RETURNING id
                """, Long.class);
        User staff = new User();
        staff.setId(staffId);
        staff.setRole(User.Role.STAFF);
        staff.setStatus(User.Status.ACTIVE);
        when(accounts.loadOrProvision("user_staff")).thenReturn(staff);

        catId = jdbc.queryForObject("INSERT INTO categories (name, slug) VALUES ('CPU', 'cpu') RETURNING id", Long.class);
        brandId = jdbc.queryForObject("INSERT INTO brands (name, slug) VALUES ('AMD', 'amd') RETURNING id", Long.class);

        long oosProdId = jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug, status)
                VALUES (?, ?, 'Ryzen 5 7600', 'ryzen-5-7600', 'OUT_OF_STOCK') RETURNING id
                """, Long.class, catId, brandId);
        activeProdId = jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug, status)
                VALUES (?, ?, 'Ryzen 7 7800X3D', 'ryzen-7-7800x3d', 'ACTIVE') RETURNING id
                """, Long.class, catId, brandId);

        oosVariantId = jdbc.queryForObject("""
                INSERT INTO product_variants (product_id, sku, variant_name, list_price, sale_price, stock_quantity, low_stock_threshold)
                VALUES (?, 'AMD-7600-BOX', 'Box', 6000000, 5500000, 0, 5) RETURNING id
                """, Long.class, oosProdId);

        lowVariantId = jdbc.queryForObject("""
                INSERT INTO product_variants (product_id, sku, variant_name, list_price, sale_price, stock_quantity, low_stock_threshold)
                VALUES (?, 'AMD-7800X3D-TRAY', 'Tray', 10000000, 9500000, 5, 5) RETURNING id
                """, Long.class, activeProdId);
        jdbc.update("""
                INSERT INTO inventory_transactions (variant_id, transaction_type, quantity_before, quantity_change, quantity_after, note, performed_by)
                VALUES (?, 'STOCK_IN', 0, 5, 5, 'Seed initial', ?)
                """, lowVariantId, staffId);

        healthyVariantId = jdbc.queryForObject("""
                INSERT INTO product_variants (product_id, sku, variant_name, list_price, sale_price, stock_quantity, low_stock_threshold)
                VALUES (?, 'AMD-7800X3D-BOX', 'Box', 11000000, 10500000, 10, 5) RETURNING id
                """, Long.class, activeProdId);
        jdbc.update("""
                INSERT INTO inventory_transactions (variant_id, transaction_type, quantity_before, quantity_change, quantity_after, note, performed_by)
                VALUES (?, 'STOCK_IN', 0, 10, 10, 'Seed initial', ?)
                """, healthyVariantId, staffId);
    }

    @Test
    void filterLowStockAndOutOfStockWorksAccurately() {
        InventorySkuPage all = service.listSkus("user_staff", "", "ALL", null, null, 0, 20).page();
        assertEquals(3, all.totalElements());
        assertEquals(2, all.lowStockCount());
        assertEquals(1, all.outOfStockCount());

        InventorySkuPage low = service.listSkus("user_staff", "", "LOW_STOCK", null, null, 0, 20).page();
        assertEquals(2, low.totalElements());
        assertTrue(low.items().stream().allMatch(i -> i.stockQuantity() <= i.lowStockThreshold()));

        InventorySkuPage oos = service.listSkus("user_staff", "", "OUT_OF_STOCK", null, null, 0, 20).page();
        assertEquals(1, oos.totalElements());
        assertEquals("AMD-7600-BOX", oos.items().getFirst().sku());

        // Verify SQL LIKE wildcard '_' is escaped properly (must not match '-' in 'AMD-7600-BOX')
        InventorySkuPage wildcardMiss = service.listSkus("user_staff", "7600_BOX", "ALL", null, null, 0, 20).page();
        assertEquals(0, wildcardMiss.totalElements());
    }

    @Test
    void sortSkusByNamePriceStockAndStablePagination() {
        long pDay = jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug, status)
                VALUES (?, ?, 'Dây nguồn', 'day-nguon', 'ACTIVE') RETURNING id
                """, Long.class, catId, brandId);
        long pDen = jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug, status)
                VALUES (?, ?, 'Đèn LED', 'den-led', 'ACTIVE') RETURNING id
                """, Long.class, catId, brandId);
        long pEth = jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug, status)
                VALUES (?, ?, 'Ethernet Card', 'ethernet-card', 'ACTIVE') RETURNING id
                """, Long.class, catId, brandId);

        // Tied sale_price = 9500000 and tied stock_quantity = 5 to verify deterministic tie-breaking by id
        jdbc.update("""
                INSERT INTO product_variants (product_id, sku, variant_name, list_price, sale_price, stock_quantity, low_stock_threshold)
                VALUES (?, 'SKU-DAY', 'Standard', 10000000, 9500000, 5, 2),
                       (?, 'SKU-DEN', 'Standard', 500000, 400000, 20, 2),
                       (?, 'SKU-ETH', 'Standard', 10000000, 9500000, 5, 2)
                """, pDay, pDen, pEth);

        InventoryService.InventorySkuResult byNameAscResult = service.listSkus("user_staff", "", "ALL", null, "name,asc", 0, 20);
        assertEquals("name,asc", byNameAscResult.meta().sort());
        List<String> byNameAsc = byNameAscResult.page().items().stream().map(InventoryDtos.InventorySkuItem::sku).toList();
        assertEquals(List.of(
                "SKU-DAY", "SKU-DEN", "SKU-ETH", "AMD-7600-BOX", "AMD-7800X3D-BOX", "AMD-7800X3D-TRAY"
        ), byNameAsc);

        List<String> byNameDesc = service.listSkus("user_staff", "", "ALL", null, "name,desc", 0, 20)
                .page().items().stream().map(InventoryDtos.InventorySkuItem::sku).toList();
        assertEquals(byNameAsc.reversed(), byNameDesc);

        List<String> byPriceAsc = service.listSkus("user_staff", "", "ALL", null, "price,asc", 0, 20)
                .page().items().stream().map(InventoryDtos.InventorySkuItem::sku).toList();
        assertEquals(List.of(
                "SKU-DEN", "AMD-7600-BOX", "AMD-7800X3D-TRAY", "SKU-DAY", "SKU-ETH", "AMD-7800X3D-BOX"
        ), byPriceAsc);

        List<String> byPriceDesc = service.listSkus("user_staff", "", "ALL", null, "price,desc", 0, 20)
                .page().items().stream().map(InventoryDtos.InventorySkuItem::sku).toList();
        assertEquals(byPriceAsc.reversed(), byPriceDesc);

        List<String> byStockDesc = service.listSkus("user_staff", "", "ALL", null, "stock,desc", 0, 20)
                .page().items().stream().map(InventoryDtos.InventorySkuItem::sku).toList();
        assertEquals(List.of(
                "SKU-DEN", "AMD-7800X3D-BOX", "SKU-ETH", "SKU-DAY", "AMD-7800X3D-TRAY", "AMD-7600-BOX"
        ), byStockDesc);

        List<String> byStockAsc = service.listSkus("user_staff", "", "ALL", null, "stock,asc", 0, 20)
                .page().items().stream().map(InventoryDtos.InventorySkuItem::sku).toList();
        assertEquals(byStockDesc.reversed(), byStockAsc);

        // Stable pagination across tied values: concatenating pages of size 2 matches unpaginated order with no duplicates
        List<String> paged = new ArrayList<>();
        for (int p = 0; p < 3; p++) {
            paged.addAll(service.listSkus("user_staff", "", "ALL", null, "price,desc", p, 2)
                    .page().items().stream().map(InventoryDtos.InventorySkuItem::sku).toList());
        }
        assertEquals(byPriceDesc, paged);

        BusinessException badSort = assertThrows(BusinessException.class,
                () -> service.listSkus("user_staff", "", "ALL", null, "invalid,asc", 0, 20));
        assertEquals(ErrorCode.VALIDATION_ERROR, badSort.code());
    }

    @Test
    void stockInReopensOutOfStockAndAdjustRejectsNegative() {
        StockMutationResult inResult = service.stockIn("user_staff", new StockInRequest(oosVariantId, 8, "Nhập lô tháng 12"));
        assertTrue(inResult.productReopened());
        assertEquals(8, inResult.sku().stockQuantity());
        assertEquals("ACTIVE", inResult.sku().productStatus());

        BusinessException negEx = assertThrows(BusinessException.class,
                () -> service.adjustStock("user_staff", new StockAdjustmentRequest(lowVariantId, -6, "Kiểm kê thiếu")));
        assertEquals(ErrorCode.VALIDATION_ERROR, negEx.code());

        StockMutationResult adjResult = service.adjustStock("user_staff",
                new StockAdjustmentRequest(lowVariantId, -2, "Hư hỏng 2 hộp"));
        assertEquals(3, adjResult.sku().stockQuantity());

        InventoryTransactionPage txPage = service.listTransactions("user_staff", null, "", "", 0, 20);
        assertTrue(txPage.totalElements() >= 4);

        Integer mismatches = jdbc.queryForObject("""
                SELECT COUNT(*)
                FROM (
                    SELECT pv.id
                    FROM product_variants pv
                    LEFT JOIN inventory_transactions it ON it.variant_id = pv.id
                    GROUP BY pv.id, pv.stock_quantity
                    HAVING pv.stock_quantity <> COALESCE(SUM(it.quantity_change), 0)
                ) m
                """, Integer.class);
        assertEquals(0, mismatches);
    }

    @Test
    void concurrentNegativeAdjustmentsNeverViolateZeroNegativeInventory() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(4);
        try {
            List<Callable<Boolean>> tasks = new ArrayList<>();
            for (int i = 0; i < 4; i++) {
                tasks.add(() -> {
                    try {
                        service.adjustStock("user_staff", new StockAdjustmentRequest(healthyVariantId, -4, "Kiểm kê đồng thời"));
                        return true;
                    } catch (BusinessException ex) {
                        return false;
                    }
                });
            }
            List<Future<Boolean>> futures = pool.invokeAll(tasks);
            int succeeded = 0;
            for (Future<Boolean> f : futures) {
                if (f.get()) succeeded++;
            }
            // Initial stock = 10; each adjustment = -4 -> at most 2 can succeed (10 -> 6 -> 2), remaining 2 must be rejected.
            assertEquals(2, succeeded);
            Integer finalStock = jdbc.queryForObject("SELECT stock_quantity FROM product_variants WHERE id = ?", Integer.class, healthyVariantId);
            assertEquals(2, finalStock);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void concurrentAdjustZeroAndStockInOnSiblingSkusKeepProductActive() throws Exception {
        // Bring healthyVariantId to 0 first so only lowVariantId has stock on activeProdId
        service.adjustStock("user_staff", new StockAdjustmentRequest(healthyVariantId, -10, "Chuẩn bị kiểm kê"));

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CyclicBarrier barrier = new CyclicBarrier(2);
            Future<StockMutationResult> f1 = pool.submit(() -> {
                barrier.await();
                return service.adjustStock("user_staff", new StockAdjustmentRequest(lowVariantId, -5, "SKU A về 0"));
            });
            Future<StockMutationResult> f2 = pool.submit(() -> {
                barrier.await();
                return service.stockIn("user_staff", new StockInRequest(healthyVariantId, 6, "Nhập lại SKU B"));
            });
            f1.get();
            f2.get();

            String productStatus = jdbc.queryForObject("SELECT status FROM products WHERE id = ?", String.class, activeProdId);
            assertEquals("ACTIVE", productStatus);
        } finally {
            pool.shutdownNow();
        }
    }
}
