package vn.soopishop.catalog;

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
import java.math.BigDecimal;
import java.util.List;
import java.util.concurrent.*;
import java.util.function.Supplier;
import static org.junit.jupiter.api.Assertions.*;
import static vn.soopishop.catalog.CatalogDtos.*;

@Testcontainers(disabledWithoutDocker = true)
class CatalogPostgresTest {
    @Container static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;
    CatalogService service;
    JdbcTemplate jdbc;
    TransactionTemplate transaction;
    long categoryId, brandId, productId;
    @BeforeAll static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }
    private <T> T write(Supplier<T> operation) { return transaction.execute(status -> operation.get()); }
    @BeforeEach void setup() {
        jdbc = new JdbcTemplate(source);
        jdbc.execute("TRUNCATE users, categories, brands RESTART IDENTITY CASCADE");
        transaction = new TransactionTemplate(new DataSourceTransactionManager(source));
        service = new CatalogService(new CatalogRepository(JdbcClient.create(source)));
        categoryId = write(() -> service.saveCategory(null, new CategoryInput(null, "CPU", "cpu", "", true))).id();
        brandId = write(() -> service.saveBrand(null, new BrandInput("Intel", "intel", null, true))).id();
        productId = write(() -> service.saveProduct(null, input("ACTIVE"))).id();
    }
    private ProductInput input(String status) { return new ProductInput(categoryId, brandId, "CPU", "cpu-box", "CPU description", 36, "NEW_FULLBOX", status); }
    private VariantInput sku(String code, boolean active) { return new VariantInput(code, "Box", new BigDecimal("100"), new BigDecimal("90"), 5, active); }

    @Test void crudMappingsSearchAndRestoreWorkOnActualPostgres() {
        Variant variant = write(() -> service.saveVariant(productId, null, sku("CPU-01", true)));
        assertEquals(0, variant.stockQuantity());
        assertEquals(1, service.products("cpu-01", 0, 0, "", 0, 20).totalElements());
        assertEquals(0, service.products("%", 0, 0, "", 0, 20).totalElements());
        write(() -> { service.hideProduct(productId); service.hideVariant(productId, variant.id()); return null; });
        assertEquals("INACTIVE", service.detail(productId).product().status());
        assertFalse(service.detail(productId).variants().getFirst().active());
        write(() -> service.saveProduct(productId, input("ACTIVE")));
        write(() -> service.saveVariant(productId, variant.id(), sku("CPU-01", true)));
        assertEquals("ACTIVE", service.detail(productId).product().status());
        assertTrue(service.detail(productId).variants().getFirst().active());
        assertTrue(service.categories().getFirst().active()); assertTrue(service.brands().getFirst().active());
    }
    @Test void categoryAndBrandProductCountsIncludeInactiveProductsAndZeroCounts() {
        write(() -> service.saveProduct(null, new ProductInput(categoryId, brandId, "Hidden CPU", "hidden-cpu", "", 12, "TRAY", "INACTIVE")));
        Category emptyCat = write(() -> service.saveCategory(null, new CategoryInput(null, "GPU", "gpu", "", true)));
        Brand emptyBrand = write(() -> service.saveBrand(null, new BrandInput("AMD", "amd", null, true)));
        assertEquals(0L, emptyCat.productCount());
        assertEquals(0L, emptyBrand.productCount());

        var categoriesById = service.categories().stream().collect(java.util.stream.Collectors.toMap(Category::id, Category::productCount));
        assertEquals(2L, categoriesById.get(categoryId));
        assertEquals(0L, categoriesById.get(emptyCat.id()));

        var brandsById = service.brands().stream().collect(java.util.stream.Collectors.toMap(Brand::id, Brand::productCount));
        assertEquals(2L, brandsById.get(brandId));
        assertEquals(0L, brandsById.get(emptyBrand.id()));

        Category updatedCat = write(() -> service.saveCategory(categoryId, new CategoryInput(null, "CPU Updated", "cpu", "", true)));
        Brand updatedBrand = write(() -> service.saveBrand(brandId, new BrandInput("Intel Updated", "intel", null, true)));
        assertEquals(2L, updatedCat.productCount());
        assertEquals(2L, updatedBrand.productCount());
    }
    @Test void typedSpecsAndImagesRoundTripAndRejectedReplacementPreservesData() {
        Attribute attribute = write(() -> service.saveAttribute(categoryId, null, new AttributeInput("Cores", "cores", "core", "NUMBER", true, 0)));
        assertTrue(service.attributes(categoryId).getFirst().filterable());
        write(() -> service.specifications(productId, new SpecificationsInput(List.of(new SpecificationInput(null, attribute.id(), "8")))));
        assertEquals(0, new BigDecimal("8").compareTo(service.detail(productId).specifications().getFirst().valueNumber()));
        write(() -> service.images(productId, new ImagesInput(List.of(new ImageInput(null, "https://example.com/cpu.png", true, 0)))));
        assertTrue(service.detail(productId).images().getFirst().primaryImage());
        assertThrows(BusinessException.class, () -> write(() -> service.specifications(productId,
                new SpecificationsInput(List.of(new SpecificationInput(null, attribute.id(), "wrong"))))));
        assertEquals("8", service.detail(productId).specifications().getFirst().valueText());
    }
    @Test void softDeletePreservesOrderSnapshotsAndStock() {
        Variant variant = write(() -> service.saveVariant(productId, null, sku("CPU-01", true)));
        jdbc.update("INSERT INTO users (clerk_user_id, full_name, email) VALUES ('user_test', 'Test', 'test@example.com')");
        jdbc.update("""
                INSERT INTO orders (order_code,user_id,status,payment_method,payment_status,recipient_name,recipient_phone,shipping_address,subtotal_amount,final_total)
                VALUES ('ORD-1',1,'PENDING','COD','UNPAID','Test','0900000000','UIT',90,90)
                """);
        jdbc.update("""
                INSERT INTO order_items (order_id,product_id,variant_id,product_name_snapshot,variant_name_snapshot,sku_snapshot,list_price_snapshot,unit_price_snapshot,quantity,line_subtotal)
                VALUES (1,?,?,'CPU snapshot','Box snapshot','CPU-01',100,90,1,90)
                """, productId, variant.id());
        jdbc.update("UPDATE product_variants SET stock_quantity = 7 WHERE id = ?", variant.id());
        jdbc.update("""
                INSERT INTO inventory_transactions (variant_id,transaction_type,quantity_before,quantity_change,quantity_after,performed_by)
                VALUES (?,'STOCK_IN',0,7,7,1)
                """, variant.id());
        write(() -> { service.hideProduct(productId); service.hideVariant(productId, variant.id()); return null; });
        write(() -> service.saveVariant(productId, variant.id(), sku("CPU-01", true)));
        assertEquals(7, service.detail(productId).variants().getFirst().stockQuantity());
        assertEquals("CPU snapshot", jdbc.queryForObject("SELECT product_name_snapshot FROM order_items", String.class));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM inventory_transactions", Integer.class));
    }
    @Test void concurrentDuplicateSkuCreationIsSerialized() throws Exception {
        var executor = Executors.newFixedThreadPool(2);
        var ready = new CountDownLatch(2);
        var start = new CountDownLatch(1);
        Callable<Boolean> create = () -> {
            ready.countDown(); start.await(10, TimeUnit.SECONDS);
            try { write(() -> service.saveVariant(productId, null, sku("CPU-RACE", true))); return true; }
            catch (BusinessException exception) { return false; }
        };
        try {
            var first = executor.submit(create); var second = executor.submit(create);
            assertTrue(ready.await(10, TimeUnit.SECONDS)); start.countDown();
            assertNotEquals(first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS));
            assertEquals(1, service.detail(productId).variants().size());
        } finally { start.countDown(); executor.shutdownNow(); }
    }
}
