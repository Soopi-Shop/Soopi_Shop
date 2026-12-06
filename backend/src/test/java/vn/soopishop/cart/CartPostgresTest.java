package vn.soopishop.cart;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.soopishop.cart.CartDtos.AddCartItemRequest;
import vn.soopishop.cart.CartDtos.CartResponse;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Runs CartRepository + CartService against PostgreSQL 16 with real Flyway schema. */
@Testcontainers(disabledWithoutDocker = true)
class CartPostgresTest {

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;

    JdbcTemplate jdbc;
    CartService service;
    long customer1Id, customer2Id;
    long activeProductId, inactiveProductId;
    long cpuVariantId, ramVariantId, outOfStockVariantId, inactiveVariantId, hiddenProductVariantId;

    @BeforeAll
    static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }

    @BeforeEach
    void seed() {
        jdbc = new JdbcTemplate(source);
        jdbc.execute("TRUNCATE users, categories, brands RESTART IDENTITY CASCADE");

        customer1Id = insertUser("clerk_cust_1", "Khanh Customer", "cust1@soopi.vn", "CUSTOMER");
        customer2Id = insertUser("clerk_cust_2", "Other Customer", "cust2@soopi.vn", "CUSTOMER");

        UserAccountService accounts = mock(UserAccountService.class);
        when(accounts.loadOrProvision("clerk_cust_1")).thenReturn(user(customer1Id, "clerk_cust_1", User.Role.CUSTOMER));
        when(accounts.loadOrProvision("clerk_cust_2")).thenReturn(user(customer2Id, "clerk_cust_2", User.Role.CUSTOMER));

        service = new CartService(new CartRepository(JdbcClient.create(source)), accounts);

        long cpuCat = jdbc.queryForObject(
                "INSERT INTO categories(name, slug, is_active) VALUES ('CPU', 'cpu', TRUE) RETURNING id", Long.class);
        long amdBrand = jdbc.queryForObject(
                "INSERT INTO brands(name, slug, is_active) VALUES ('AMD', 'amd', TRUE) RETURNING id", Long.class);

        activeProductId = jdbc.queryForObject("""
                INSERT INTO products(category_id, brand_id, name, slug, status)
                VALUES (?, ?, 'AMD Ryzen 7 7800X3D', 'ryzen-7800x3d', 'ACTIVE') RETURNING id
                """, Long.class, cpuCat, amdBrand);
        cpuVariantId = insertVariant(activeProductId, "AMD-7800X3D-BOX", "Box Chính hãng", "10990000", "9890000", 5, true);
        ramVariantId = insertVariant(activeProductId, "AMD-7800X3D-TRAY", "Tray", "9500000", "9200000", 3, true);
        outOfStockVariantId = insertVariant(activeProductId, "AMD-7800X3D-OOS", "Hết hàng", "9000000", "8500000", 0, true);
        inactiveVariantId = insertVariant(activeProductId, "AMD-7800X3D-OLD", "Ngừng bán", "8000000", "7000000", 10, false);

        jdbc.update("INSERT INTO product_images(product_id, variant_id, image_url, is_primary, sort_order) VALUES (?, NULL, 'https://img/prod.png', TRUE, 1)",
                activeProductId);
        jdbc.update("INSERT INTO product_images(product_id, variant_id, image_url, is_primary, sort_order) VALUES (?, ?, 'https://img/tray.png', TRUE, 1)",
                activeProductId, ramVariantId);

        inactiveProductId = jdbc.queryForObject("""
                INSERT INTO products(category_id, brand_id, name, slug, status)
                VALUES (?, ?, 'Old CPU', 'old-cpu', 'INACTIVE') RETURNING id
                """, Long.class, cpuCat, amdBrand);
        hiddenProductVariantId = insertVariant(inactiveProductId, "OLD-CPU-1", "Default", "3000000", "2500000", 8, true);
    }

    @Test
    void fullCartCrudCumulativeQuantityAndBackendPricing() {
        assertTrue(service.getCart("clerk_cust_1").items().isEmpty());

        CartResponse added1 = service.addItem("clerk_cust_1", cpuVariantId, 2);
        assertEquals(1, added1.items().size());
        assertEquals(2, added1.totalItems());
        assertEquals("https://img/prod.png", added1.items().get(0).imageUrl());
        assertEquals(0, new BigDecimal("19780000.00").compareTo(added1.subtotalAmount()));
        assertEquals(0, new BigDecimal("2200000.00").compareTo(added1.productDiscount()));

        // Adding same variant increments quantity cumulatively (2 + 2 = 4 <= 5)
        CartResponse added2 = service.addItem("clerk_cust_1", cpuVariantId, 2);
        assertEquals(1, added2.items().size());
        assertEquals(4, added2.items().get(0).quantity());
        assertEquals(0, new BigDecimal("39560000.00").compareTo(added2.subtotalAmount()));

        // Adding 2 more exceeds stock (4 + 2 = 6 > 5) -> 409 CART_EXCEEDS_STOCK with availableStock = 5
        BusinessException overflow = assertThrows(BusinessException.class,
                () -> service.addItem("clerk_cust_1", cpuVariantId, 2));
        assertEquals(ErrorCode.CART_EXCEEDS_STOCK, overflow.code());
        assertEquals(5, overflow.metadata().get("availableStock"));

        // Add second variant (prefers variant-specific image)
        CartResponse twoItems = service.addItem("clerk_cust_1", ramVariantId, 1);
        assertEquals(2, twoItems.items().size());
        assertEquals(5, twoItems.totalItems());
        assertEquals("https://img/tray.png", twoItems.items().get(1).imageUrl());
        assertEquals(0, new BigDecimal("48760000.00").compareTo(twoItems.subtotalAmount()));

        // Update quantity of first item
        long firstCartItemId = twoItems.items().get(0).cartItemId();
        CartResponse updated = service.updateItem("clerk_cust_1", firstCartItemId, 3);
        assertEquals(4, updated.totalItems());
        assertEquals(0, new BigDecimal("38870000.00").compareTo(updated.subtotalAmount()));

        // Cannot update another user's cart item
        BusinessException notOwner = assertThrows(BusinessException.class,
                () -> service.updateItem("clerk_cust_2", firstCartItemId, 1));
        assertEquals(ErrorCode.CART_ITEM_NOT_FOUND, notOwner.code());

        // Remove first item
        CartResponse removed = service.removeItem("clerk_cust_1", firstCartItemId);
        assertEquals(1, removed.items().size());
        assertEquals(ramVariantId, removed.items().get(0).variantId());
        assertEquals(0, new BigDecimal("9200000.00").compareTo(removed.subtotalAmount()));
    }

    @Test
    void detectsLiveStockDropAndInactiveItemsOnRead() {
        CartResponse added = service.addItem("clerk_cust_1", cpuVariantId, 4);
        assertFalse(added.hasUnavailableItems());

        // Simulate concurrent checkout lowering stock from 5 -> 2
        jdbc.update("UPDATE product_variants SET stock_quantity = 2 WHERE id = ?", cpuVariantId);

        CartResponse refreshed = service.getCart("clerk_cust_1");
        assertTrue(refreshed.hasUnavailableItems());
        assertFalse(refreshed.items().get(0).available());
        assertEquals(2, refreshed.items().get(0).availableStock());
        assertTrue(refreshed.items().get(0).statusMessage().contains("2"));
        assertEquals(1, refreshed.warnings().size());

        // Customer lowers quantity back to available stock (2) -> cart becomes valid again
        CartResponse fixed = service.updateItem("clerk_cust_1", refreshed.items().get(0).cartItemId(), 2);
        assertFalse(fixed.hasUnavailableItems());
        assertTrue(fixed.items().get(0).available());
    }

    @Test
    void syncMergesGuestCartClampsStockAndSkipsUnavailableItems() {
        service.addItem("clerk_cust_1", cpuVariantId, 2);

        CartResponse synced = service.syncGuestCart("clerk_cust_1", List.of(
                new AddCartItemRequest(cpuVariantId, 5),      // 2 + 5 > 5 -> clamped to 5 with warning
                new AddCartItemRequest(ramVariantId, 2),      // valid -> added
                new AddCartItemRequest(outOfStockVariantId, 1), // stock 0 -> skipped with warning
                new AddCartItemRequest(inactiveVariantId, 1), // inactive variant -> skipped with warning
                new AddCartItemRequest(hiddenProductVariantId, 1) // inactive product -> skipped with warning
        ));

        assertEquals(2, synced.items().size());
        assertEquals(5, synced.items().get(0).quantity());
        assertEquals(2, synced.items().get(1).quantity());
        assertFalse(synced.hasUnavailableItems());
        assertEquals(4, synced.warnings().size());
    }

    @Test
    void productVariantsReturnsOnlyActiveVariantsAndHidesInactiveOrNoActiveVariantProducts() {
        var variants = service.productVariants(activeProductId);
        assertEquals(3, variants.size());
        assertEquals(List.of(ramVariantId, cpuVariantId, outOfStockVariantId),
                variants.stream().map(CartDtos.ProductVariantOption::id).toList());

        BusinessException hidden = assertThrows(BusinessException.class, () -> service.productVariants(inactiveProductId));
        assertEquals(ErrorCode.CATALOG_NOT_FOUND, hidden.code());

        // Active product whose only variant is inactive must also return 404 (consistent with N1-32 visibility).
        long noActiveSkuProduct = jdbc.queryForObject("""
                INSERT INTO products(category_id, brand_id, name, slug, status)
                VALUES (1, 1, 'No Active SKU', 'no-active-sku', 'ACTIVE') RETURNING id
                """, Long.class);
        insertVariant(noActiveSkuProduct, "NO-ACTIVE-1", "Hidden", "1000000", "900000", 5, false);

        BusinessException noVariant = assertThrows(BusinessException.class, () -> service.productVariants(noActiveSkuProduct));
        assertEquals(ErrorCode.CATALOG_NOT_FOUND, noVariant.code());
    }

    @Test
    void quoteGuestCartOmitsHiddenProductAndInactiveVariantWithoutLeakingDetails() {
        CartResponse quote = service.quoteGuestCart(List.of(
                new AddCartItemRequest(cpuVariantId, 1),
                new AddCartItemRequest(inactiveVariantId, 1),
                new AddCartItemRequest(hiddenProductVariantId, 1)));

        assertEquals(1, quote.items().size());
        assertEquals(cpuVariantId, quote.items().get(0).variantId());
        assertEquals(2, quote.warnings().size());
        assertTrue(quote.warnings().stream().noneMatch(w -> w.message().contains("Old CPU") || w.message().contains("Ngừng bán")));
    }

    private long insertUser(String clerkId, String fullName, String email, String role) {
        return jdbc.queryForObject("""
                INSERT INTO users(clerk_user_id, full_name, email, role, status)
                VALUES (?, ?, ?, ?, 'ACTIVE') RETURNING id
                """, Long.class, clerkId, fullName, email, role);
    }

    private long insertVariant(long productId, String sku, String name, String listPrice, String salePrice,
                               int stock, boolean active) {
        return jdbc.queryForObject("""
                INSERT INTO product_variants(product_id, sku, variant_name, list_price, sale_price, stock_quantity, is_active)
                VALUES (?, ?, ?, ?::numeric, ?::numeric, ?, ?) RETURNING id
                """, Long.class, productId, sku, name, listPrice, salePrice, stock, active);
    }

    private static User user(long id, String clerkId, User.Role role) {
        User u = new User();
        u.setId(id);
        u.setClerkUserId(clerkId);
        u.setRole(role);
        u.setStatus(User.Status.ACTIVE);
        return u;
    }
}
