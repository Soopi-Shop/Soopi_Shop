package vn.soopishop.product;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static vn.soopishop.product.ProductSearchDtos.*;

/** Runs the real SQL against PostgreSQL 16 with the Flyway schema (skipped locally when Docker is absent). */
@Testcontainers(disabledWithoutDocker = true)
class ProductSearchPostgresTest {
    @Container static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;

    JdbcTemplate jdbc;
    ProductSearchService service;
    long cpu, cpuTray, ram, amd, intel, kingston;
    long ryzen, i5, i9, fury;

    @BeforeAll static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }

    @BeforeEach void seed() {
        jdbc = new JdbcTemplate(source);
        jdbc.execute("TRUNCATE users, categories, brands RESTART IDENTITY CASCADE");
        service = new ProductSearchService(new ProductSearchRepository(JdbcClient.create(source)));

        cpu = category("CPU", "cpu", null, true);
        cpuTray = category("CPU Tray", "cpu-tray", cpu, true);
        ram = category("RAM", "ram", null, true);
        long hiddenCategory = category("Cũ", "old", null, false);
        amd = brand("AMD", true);
        intel = brand("Intel", true);
        kingston = brand("Kingston", true);
        long hiddenBrand = brand("Hidden", false);

        long socket = attribute(cpu, "socket", "TEXT", true);
        long cores = attribute(cpu, "cores", "NUMBER", true);
        long notes = attribute(cpu, "notes", "TEXT", false);
        long trayCores = attribute(cpuTray, "cores", "NUMBER", true);
        long capacity = attribute(ram, "capacity", "NUMBER", true);

        ryzen = product(cpu, amd, "AMD Ryzen 7 7800X3D", "ACTIVE", "2026-11-01");
        variant(ryzen, "AMD-7800X3D", "9890000", "10990000", 5, true);
        spec(ryzen, null, socket, "AM5", null);
        spec(ryzen, null, cores, "8 nhân", "8");
        spec(ryzen, null, notes, "Gaming", null);
        image(ryzen, "https://img/ryzen-2.png", false, 2);
        image(ryzen, "https://img/ryzen-1.png", true, 1);

        i5 = product(cpu, intel, "Intel Core i5-14600K", "OUT_OF_STOCK", "2026-11-02");
        variant(i5, "INT-14600K", "7500000", "8000000", 0, true);
        spec(i5, null, socket, "lga1700 ", null);
        spec(i5, null, cores, "14 nhân", "14");

        i9 = product(cpuTray, intel, "Intel Core i9-14900K Tray", "ACTIVE", "2026-11-03");
        variant(i9, "INT-14900K-TRAY", "15000000", "16000000", 2, true);
        spec(i9, null, trayCores, "24 nhân", "24");

        fury = product(ram, kingston, "Kingston Fury 100%_Beast DDR5", "ACTIVE", "2026-11-04");
        long fury16 = variant(fury, "KF-16GB", "1200000", "1500000", 3, true);
        long fury32 = variant(fury, "KF-32GB", "2500000", "2800000", 0, true);
        long fury64 = variant(fury, "KF-64GB", "1000000", "6000000", 9, false);
        spec(fury, fury16, capacity, "16 GB", "16");
        spec(fury, fury32, capacity, "32 GB", "32");
        spec(fury, fury64, capacity, "64 GB", "64");

        long inactive = product(cpu, amd, "AMD Ryzen 5 7600 Inactive", "INACTIVE", "2026-11-05");
        variant(inactive, "AMD-7600", "4000000", "4500000", 9, true);
        long badBrand = product(cpu, hiddenBrand, "Hidden brand CPU", "ACTIVE", "2026-11-06");
        variant(badBrand, "HB-1", "1000000", "1000000", 9, true);
        long badCategory = product(hiddenCategory, amd, "Old category CPU", "ACTIVE", "2026-11-07");
        variant(badCategory, "OLD-1", "1000000", "1000000", 9, true);
        long noVariant = product(cpu, amd, "AMD without active SKU", "ACTIVE", "2026-11-08");
        variant(noVariant, "AMD-NONE", "1000000", "1000000", 9, false);
    }

    // ---------------------------------------------------------------- search

    @Test void listsOnlyVisibleProductsNewestFirst() {
        var result = search();
        assertEquals(List.of(fury, i9, i5, ryzen), ids(result));
        assertEquals(4, result.meta().totalElements());
        assertEquals(1, result.meta().totalPages());
        assertEquals("createdAt,desc", result.meta().sort());

        ProductSummary first = result.data().items().stream().filter(p -> p.id() == ryzen).findFirst().orElseThrow();
        assertEquals("CPU", first.categoryName());
        assertEquals("AMD", first.brandName());
        assertEquals("https://img/ryzen-1.png", first.primaryImageUrl());
        assertEquals(0, new BigDecimal("9890000").compareTo(first.minSalePrice()));
        assertTrue(first.inStock());
        // The inactive 64GB SKU (1.0M) must not lower the advertised price.
        ProductSummary ramItem = result.data().items().get(0);
        assertEquals(0, new BigDecimal("1200000").compareTo(ramItem.minSalePrice()));
    }

    @Test void keywordMatchesNameOrSkuCaseInsensitiveAndLiterally() {
        assertEquals(List.of(ryzen), ids(search("keyword", "7800x3d")));
        assertEquals(List.of(i9), ids(search("keyword", "int-14900k")));
        assertEquals(List.of(fury), ids(search("keyword", "100%_beast")));
        assertEquals(List.of(), ids(search("keyword", "100%x")));
        assertEquals(List.of(), ids(search("keyword", "Ryzen 5 7600"))); // INACTIVE product stays hidden
        // A SKU hit only exposes that SKU's price.
        assertEquals(0, new BigDecimal("2500000").compareTo(search("keyword", "KF-32").data().items().get(0).minSalePrice()));
    }

    @Test void categoryIncludesChildrenAndBrandsFilter() {
        assertEquals(List.of(i9, i5, ryzen), ids(search("categoryId", String.valueOf(cpu))));
        assertEquals(List.of(i9), ids(search("categoryId", String.valueOf(cpuTray))));
        assertEquals(List.of(i9, i5), ids(search("categoryId", String.valueOf(cpu), "brandIds", String.valueOf(intel))));
        assertEquals(List.of(fury, ryzen), ids(search("brandIds", amd + "," + kingston)));
        assertEquals(List.of(), ids(search("categoryId", "999999")));
    }

    @Test void priceAndStockAreEvaluatedOnTheSameVariant() {
        assertEquals(List.of(i9, ryzen), ids(search("minPrice", "9000000", "maxPrice", "15000000")));
        var ram32 = search("minPrice", "2000000");
        assertTrue(ids(ram32).contains(fury));
        assertEquals(0, new BigDecimal("2500000").compareTo(item(ram32, fury).minSalePrice()));
        assertFalse(item(ram32, fury).inStock());

        assertEquals(List.of(fury, i9, ryzen), ids(search("inStock", "true")));
        assertEquals(List.of(), ids(search("inStock", "true", "minPrice", "2000000", "maxPrice", "3000000")));
    }

    @Test void textSpecsAreCaseInsensitiveAndOrWithinOneCode() {
        String category = String.valueOf(cpu);
        assertEquals(List.of(ryzen), ids(search("categoryId", category, "specs[socket]", "am5")));
        assertEquals(List.of(i5, ryzen), ids(search("categoryId", category, "specs[socket]", "AM5", "specs[socket]", "LGA1700")));
        assertEquals(List.of(), ids(search("categoryId", category, "specs[socket]", "AM4")));
    }

    @Test void numberSpecsSupportExactAndRanges() {
        String category = String.valueOf(cpu);
        assertEquals(List.of(i5), ids(search("categoryId", category, "specs[cores]", "10..", "brandIds", String.valueOf(intel),
                "maxPrice", "10000000")));
        assertEquals(List.of(i5, ryzen), ids(search("categoryId", category, "specs[cores]", "8", "specs[cores]", "14")));
        assertEquals(List.of(ryzen), ids(search("categoryId", category, "specs[cores]", "..8", "specs[socket]", "AM5")));
        assertEquals(List.of(), ids(search("categoryId", category, "specs[cores]", "..8", "specs[socket]", "LGA1700")));
    }

    @Test void variantLevelSpecMustMatchTheSameVariantAsPriceAndStock() {
        String category = String.valueOf(ram);
        assertEquals(List.of(fury), ids(search("categoryId", category, "specs[capacity]", "32")));
        assertEquals(0, new BigDecimal("2500000").compareTo(
                search("categoryId", category, "specs[capacity]", "32").data().items().get(0).minSalePrice()));
        // 32GB is out of stock, 16GB is in stock: the product must not match "32GB in stock".
        assertEquals(List.of(), ids(search("categoryId", category, "specs[capacity]", "32", "inStock", "true")));
        // 32GB costs 2.5M: it must not match "32GB under 2M" just because 16GB is cheaper.
        assertEquals(List.of(), ids(search("categoryId", category, "specs[capacity]", "32", "maxPrice", "2000000")));
        // The inactive 64GB SKU is not searchable.
        assertEquals(List.of(), ids(search("categoryId", category, "specs[capacity]", "64")));
    }

    @Test void unknownOrNonFilterableSpecIsRejected() {
        for (String code : List.of("specs[vram]", "specs[notes]")) {
            BusinessException error = assertThrows(BusinessException.class,
                    () -> search("categoryId", String.valueOf(cpu), code, "x"));
            assertEquals(ErrorCode.VALIDATION_ERROR, error.code());
            assertEquals(code, error.metadata().get("field"));
        }
    }

    @Test void sortsByCheapestMatchingVariantAndPaginates() {
        assertEquals(List.of(fury, i5, ryzen, i9), ids(search("sort", "salePrice,asc")));
        assertEquals(List.of(i9, ryzen, i5, fury), ids(search("sort", "salePrice,desc")));

        var page = search("sort", "salePrice,asc", "size", "3", "page", "1");
        assertEquals(List.of(i9), ids(page));
        assertEquals(4, page.meta().totalElements());
        assertEquals(2, page.meta().totalPages());

        var beyond = search("size", "3", "page", "5");
        assertEquals(List.of(), ids(beyond));
        assertEquals(4, beyond.meta().totalElements());
    }

    @Test void parentCategoryFiltersBySubCategoryAttributesWithTheSameCode() {
        // i9 is in "CPU Tray" and its 24 cores are stored on that sub-category's own "cores" attribute.
        assertEquals(List.of(i9), ids(search("categoryId", String.valueOf(cpu), "specs[cores]", "24")));
        assertEquals(List.of(i9, i5), ids(search("categoryId", String.valueOf(cpu), "specs[cores]", "10..")));
        assertEquals(List.of(i9), ids(search("categoryId", String.valueOf(cpuTray), "specs[cores]", "24")));
        // A same-code attribute with another data type is not mixed in.
        long trayLabel = attribute(cpuTray, "socket", "NUMBER", true);
        spec(i9, null, trayLabel, "1700", "1700");
        assertEquals(List.of(), ids(search("categoryId", String.valueOf(cpu), "specs[socket]", "1700")));
    }

    @Test void advertisedSalePriceAndListPriceComeFromTheSameSku() {
        long cable = product(ram, kingston, "Cable", "ACTIVE", "2026-11-09");
        variant(cable, "CABLE-A", "1200000", "1500000", 1, true);
        variant(cable, "CABLE-B", "1300000", "1400000", 1, true);
        ProductSummary summary = item(search("keyword", "cable"), cable);
        assertEquals(0, new BigDecimal("1200000").compareTo(summary.minSalePrice()));
        assertEquals(0, new BigDecimal("1500000").compareTo(summary.minListPrice()));
        // With B as the only matching SKU both prices come from B.
        summary = item(search("keyword", "cable", "minPrice", "1250000"), cable);
        assertEquals(0, new BigDecimal("1300000").compareTo(summary.minSalePrice()));
        assertEquals(0, new BigDecimal("1400000").compareTo(summary.minListPrice()));
    }

    @Test void specValuesContainingCommasStayIntactAndFacetsCountProductsOnce() {
        long ports = attribute(ram, "ports", "TEXT", true);
        long capacity = jdbc.queryForObject(
                "SELECT id FROM category_spec_attributes WHERE category_id = ? AND code = 'capacity'", Long.class, ram);
        long dock = product(ram, kingston, "Dock", "ACTIVE", "2026-11-09");
        long dockA = variant(dock, "DOCK-A", "1000000", "1000000", 1, true);
        long dockB = variant(dock, "DOCK-B", "1100000", "1100000", 1, true);
        spec(dock, dockA, ports, "USB-C, HDMI", null);
        spec(dock, dockB, ports, "usb-c, hdmi ", null);
        spec(dock, dockA, capacity, "16 GB", "16");
        spec(dock, dockB, capacity, "16GB", "16.0");

        String category = String.valueOf(ram);
        assertEquals(List.of(dock), ids(search("categoryId", category, "specs[ports]", "USB-C, HDMI")));
        assertEquals(List.of(dock), ids(search("categoryId", category, "specs[ports]", "DisplayPort",
                "specs[ports]", "USB-C, HDMI")));

        List<SpecAttributeItem> facets = service.specAttributes(ram);
        SpecAttributeItem portFacet = facets.stream().filter(a -> a.code().equals("ports")).findFirst().orElseThrow();
        assertEquals(1, portFacet.options().size());
        assertEquals(1, portFacet.options().get(0).productCount());
        assertEquals(List.of(dock), ids(search("categoryId", category, "specs[ports]", portFacet.options().get(0).value())));

        SpecAttributeItem capacityFacet = facets.stream().filter(a -> a.code().equals("capacity")).findFirst().orElseThrow();
        SpecOption sixteen = capacityFacet.options().get(0);
        assertEquals("16", sixteen.value());
        assertEquals(2, sixteen.productCount()); // Fury + Dock; Dock's two SKUs count once
        assertEquals(2, search("categoryId", category, "specs[capacity]", "16").meta().totalElements());
    }

    // ---------------------------------------------------------------- lookups

    @Test void lookupsExposeOnlyActiveRecordsAndUsableFacets() {
        assertEquals(List.of("cpu", "ram", "cpu-tray"),
                service.categories().stream().map(CategoryItem::slug).toList());

        assertEquals(List.of("AMD", "Intel", "Kingston"), service.brands(null).stream().map(BrandItem::name).toList());
        List<BrandItem> cpuBrands = service.brands(cpu);
        assertEquals(List.of("AMD", "Intel"), cpuBrands.stream().map(BrandItem::name).toList());
        assertEquals(2, cpuBrands.get(1).productCount()); // i5 + i9 (child category)

        List<SpecAttributeItem> attributes = service.specAttributes(cpu);
        assertEquals(List.of("socket", "cores"), attributes.stream().map(SpecAttributeItem::code).toList());
        assertEquals(List.of("AM5", "lga1700"), attributes.get(0).options().stream().map(SpecOption::value).toList());
        SpecAttributeItem cores = attributes.get(1);
        // The parent lists its sub-category's products, so the tray CPU's own "cores" attribute is merged in.
        assertEquals(List.of("8", "14", "24"), cores.options().stream().map(SpecOption::value).toList());
        assertEquals("8 nhân", cores.options().get(0).label());
        assertEquals(0, new BigDecimal("8").compareTo(cores.minValue()));
        assertEquals(0, new BigDecimal("24").compareTo(cores.maxValue()));

        // Facets skip the inactive 64GB SKU.
        assertEquals(List.of("16", "32"), service.specAttributes(ram).get(0).options().stream()
                .map(SpecOption::value).toList());
        assertEquals(List.of(), service.specAttributes(999999));
    }

    // ---------------------------------------------------------------- performance (QM-PERF-01)

    @Test void filteredSearchStaysUnder500msWithLargeCatalog() {
        long socket = jdbc.queryForObject(
                "SELECT id FROM category_spec_attributes WHERE category_id = ? AND code = 'socket'", Long.class, cpu);
        jdbc.update("""
                INSERT INTO products (category_id, brand_id, name, slug, status, created_at)
                SELECT ?, CASE WHEN g % 2 = 0 THEN ? ELSE ? END, 'Bulk CPU ' || g, 'bulk-cpu-' || g, 'ACTIVE',
                       NOW() - (g || ' minutes')::interval
                FROM generate_series(1, 5000) g
                """, cpu, amd, intel);
        jdbc.update("""
                INSERT INTO product_variants (product_id, sku, variant_name, list_price, sale_price, stock_quantity)
                SELECT p.id, 'BULK-' || p.id || '-' || s, 'SKU ' || s, 30000000, 1000000 + (p.id * 997 + s * 13) % 20000000,
                       (p.id + s) % 4
                FROM products p CROSS JOIN generate_series(1, 2) s WHERE p.slug LIKE 'bulk-cpu-%'
                """);
        jdbc.update("""
                INSERT INTO product_specifications (product_id, spec_attribute_id, value_text)
                SELECT p.id, ?, CASE WHEN p.id % 3 = 0 THEN 'AM5' ELSE 'LGA1700' END
                FROM products p WHERE p.slug LIKE 'bulk-cpu-%'
                """, socket);
        jdbc.execute("ANALYZE");

        Runnable query = () -> search("categoryId", String.valueOf(cpu), "keyword", "cpu 4",
                "brandIds", amd + "," + intel, "minPrice", "2000000", "maxPrice", "15000000", "inStock", "true",
                "specs[socket]", "AM5", "sort", "salePrice,asc", "page", "1");
        for (int i = 0; i < 3; i++) query.run(); // warm up plans and caches

        List<Long> timings = new ArrayList<>();
        for (int i = 0; i < 5; i++) {
            long start = System.nanoTime();
            query.run();
            timings.add((System.nanoTime() - start) / 1_000_000);
        }
        timings.sort(Long::compare);
        long median = timings.get(2);
        System.out.println("[QM-PERF-01] product search median " + median + " ms over 5000 products: " + timings);
        assertTrue(median <= 500, "Search must answer within 500 ms (QM-PERF-01), median was " + median + " ms");
    }

    // ---------------------------------------------------------------- helpers

    private ProductSearchService.SearchResult search(String... pairs) {
        MultiValueMap<String, String> params = new LinkedMultiValueMap<>();
        for (int i = 0; i < pairs.length; i += 2) params.add(pairs[i], pairs[i + 1]);
        return service.search(ProductSearchCriteria.from(params));
    }

    private static List<Long> ids(ProductSearchService.SearchResult result) {
        return result.data().items().stream().map(ProductSummary::id).toList();
    }

    private static ProductSummary item(ProductSearchService.SearchResult result, long id) {
        return result.data().items().stream().filter(p -> p.id() == id).findFirst().orElseThrow();
    }

    private long category(String name, String slug, Long parent, boolean active) {
        return jdbc.queryForObject("INSERT INTO categories (name, slug, parent_id, is_active) VALUES (?, ?, ?, ?) RETURNING id",
                Long.class, name, slug, parent, active);
    }

    private long brand(String name, boolean active) {
        return jdbc.queryForObject("INSERT INTO brands (name, slug, is_active) VALUES (?, ?, ?) RETURNING id",
                Long.class, name, name.toLowerCase(), active);
    }

    private long attribute(long category, String code, String type, boolean filterable) {
        return jdbc.queryForObject("""
                INSERT INTO category_spec_attributes (category_id, name, code, data_type, is_filterable, display_order)
                VALUES (?, ?, ?, ?, ?, (SELECT COUNT(*) FROM category_spec_attributes WHERE category_id = ?))
                RETURNING id
                """, Long.class, category, code, code, type, filterable, category);
    }

    private long product(long category, long brand, String name, String status, String created) {
        return jdbc.queryForObject("""
                INSERT INTO products (category_id, brand_id, name, slug, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?::date) RETURNING id
                """, Long.class, category, brand, name, name.toLowerCase().replaceAll("[^a-z0-9]+", "-"), status, created);
    }

    private long variant(long product, String sku, String sale, String list, int stock, boolean active) {
        return jdbc.queryForObject("""
                INSERT INTO product_variants (product_id, sku, variant_name, list_price, sale_price, stock_quantity, is_active)
                VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id
                """, Long.class, product, sku, sku, new BigDecimal(list), new BigDecimal(sale), stock, active);
    }

    private void spec(long product, Long variant, long attribute, String text, String number) {
        jdbc.update("""
                INSERT INTO product_specifications (product_id, variant_id, spec_attribute_id, value_text, value_number)
                VALUES (?, ?, ?, ?, ?)
                """, product, variant, attribute, text, number == null ? null : new BigDecimal(number));
    }

    private void image(long product, String url, boolean primary, int order) {
        jdbc.update("INSERT INTO product_images (product_id, image_url, is_primary, sort_order) VALUES (?, ?, ?, ?)",
                product, url, primary, order);
    }

    @Test void detailLoadsImagesVariantsSpecsAndSupportsNumericSlug() {
        long socket = attribute(cpu, "socket_detail", "TEXT", true);
        long p = product(cpu, amd, "4090", "ACTIVE", "2026-11-20");
        long inactiveVariant = variant(p, "4090-HIDDEN", "8500000", "9000000", 3, false);
        variant(p, "4090-TRAY", "9000000", "9500000", 0, true);
        variant(p, "4090-BOX", "9800000", "10500000", 5, true);
        image(p, "https://img.example/side.png", false, 1);
        image(p, "https://img.example/main.png", true, 0);
        jdbc.update("INSERT INTO product_images (product_id, variant_id, image_url, is_primary, sort_order) VALUES (?, ?, ?, FALSE, 2)",
                p, inactiveVariant, "https://img.example/hidden-sku.png");
        spec(p, null, socket, "AM5", null);
        spec(p, inactiveVariant, socket, "LGA1700", null);

        var detailBySlug = service.getProductDetail("4090");
        assertEquals(p, detailBySlug.id());
        assertEquals(List.of("4090-BOX", "4090-TRAY"),
                detailBySlug.variants().stream().map(ProductSearchDtos.VariantItem::sku).toList());
        assertEquals(List.of("https://img.example/main.png", "https://img.example/side.png"),
                detailBySlug.images().stream().map(ProductSearchDtos.ImageItem::imageUrl).toList());
        assertTrue(detailBySlug.images().get(0).primaryImage());
        assertEquals(1, detailBySlug.specifications().size());

        // Product with no active variants must be hidden (404), matching search
        long noActive = product(cpu, amd, "no-active-sku", "ACTIVE", "2026-11-20");
        variant(noActive, "HIDDEN-ONLY", "1000000", "1000000", 1, false);
        var ex = assertThrows(BusinessException.class, () -> service.getProductDetail("no-active-sku"));
        assertEquals(ErrorCode.CATALOG_NOT_FOUND, ex.code());

        // Lookup by numeric ID works when no slug matches
        assertEquals(p, service.getProductDetail(String.valueOf(p)).id());
    }

    @Test void compareProductsValidatesCategoryAndLoadsSpecs() {
        var sameCategory = service.compareProducts(List.of(ryzen, i5));
        assertEquals(cpu, sameCategory.categoryId());
        assertEquals(2, sameCategory.products().size());
        assertFalse(sameCategory.attributes().isEmpty());

        // Support productIds alias
        var viaAlias = service.compareProducts(null, List.of(String.valueOf(ryzen), String.valueOf(i5)));
        assertEquals(2, viaAlias.products().size());

        // Both aliases together are ambiguous
        var bothAliases = assertThrows(BusinessException.class,
                () -> service.compareProducts(List.of("1", "2"), List.of("1", "2")));
        assertEquals(ErrorCode.VALIDATION_ERROR, bothAliases.code());

        // Repeated IDs count by distinct product count
        var repeatedIds = service.compareProducts(List.of(
                String.valueOf(ryzen), String.valueOf(ryzen),
                String.valueOf(i5), String.valueOf(i5)), null);
        assertEquals(2, repeatedIds.products().size());

        // Different category -> 422 CAT_COMPARE_DIFFERENT_CATEGORY
        var diffCat = assertThrows(BusinessException.class, () -> service.compareProducts(List.of(ryzen, fury)));
        assertEquals(ErrorCode.CAT_COMPARE_DIFFERENT_CATEGORY, diffCat.code());

        // Count < 2 or > 4 -> 400 CAT_COMPARE_INVALID_COUNT
        var tooFew = assertThrows(BusinessException.class, () -> service.compareProducts(List.of(ryzen)));
        assertEquals(ErrorCode.CAT_COMPARE_INVALID_COUNT, tooFew.code());
        var tooMany = assertThrows(BusinessException.class,
                () -> service.compareProducts(List.of(ryzen, i5, i9, fury, 999L)));
        assertEquals(ErrorCode.CAT_COMPARE_INVALID_COUNT, tooMany.code());

        // Non-numeric / empty / <= 0 -> 400 VALIDATION_ERROR
        var nonNumeric = assertThrows(BusinessException.class,
                () -> service.compareProducts(List.of("1", "abc"), null));
        assertEquals(ErrorCode.VALIDATION_ERROR, nonNumeric.code());
        var emptyToken = assertThrows(BusinessException.class,
                () -> service.compareProducts(List.of("1", "", "2"), null));
        assertEquals(ErrorCode.VALIDATION_ERROR, emptyToken.code());
        var nonPositive = assertThrows(BusinessException.class, () -> service.compareProducts(List.of(ryzen, 0L)));
        assertEquals(ErrorCode.VALIDATION_ERROR, nonPositive.code());

        // Missing or hidden (INACTIVE / no active variants / hidden category or brand) -> 404 CATALOG_NOT_FOUND
        long hiddenProd = product(cpu, amd, "hidden-cmp", "INACTIVE", "2026-11-20");
        variant(hiddenProd, "HID-SKU", "1000000", "1000000", 5, true);
        var notFound = assertThrows(BusinessException.class, () -> service.compareProducts(List.of(ryzen, hiddenProd)));
        assertEquals(ErrorCode.CATALOG_NOT_FOUND, notFound.code());

        long noActiveVarProd = product(cpu, amd, "no-active-var-cmp", "ACTIVE", "2026-11-20");
        variant(noActiveVarProd, "NAV-SKU", "1000000", "1000000", 5, false);
        var noActiveVarEx = assertThrows(BusinessException.class, () -> service.compareProducts(List.of(ryzen, noActiveVarProd)));
        assertEquals(ErrorCode.CATALOG_NOT_FOUND, noActiveVarEx.code());

        long hiddenCat = category("HiddenCmpCat", "hidden-cmp-cat", null, false);
        long hiddenCatProd = product(hiddenCat, amd, "hidden-cat-cmp", "ACTIVE", "2026-11-20");
        variant(hiddenCatProd, "HCAT-SKU", "1000000", "1000000", 5, true);
        var hiddenCatEx = assertThrows(BusinessException.class, () -> service.compareProducts(List.of(ryzen, hiddenCatProd)));
        assertEquals(ErrorCode.CATALOG_NOT_FOUND, hiddenCatEx.code());

        long hiddenBrand = brand("HiddenCmpBrand", false);
        long hiddenBrandProd = product(cpu, hiddenBrand, "hidden-brand-cmp", "ACTIVE", "2026-11-20");
        variant(hiddenBrandProd, "HBRD-SKU", "1000000", "1000000", 5, true);
        var hiddenBrandEx = assertThrows(BusinessException.class, () -> service.compareProducts(List.of(ryzen, hiddenBrandProd)));
        assertEquals(ErrorCode.CATALOG_NOT_FOUND, hiddenBrandEx.code());

        var missingId = assertThrows(BusinessException.class, () -> service.compareProducts(List.of(ryzen, 999999L)));
        assertEquals(ErrorCode.CATALOG_NOT_FOUND, missingId.code());
    }

    @Test void compareAccessoriesRequiresSameProductLevelAccessoryType() {
        long accessories = category("Phụ kiện", "phu-kien", null, true);
        long accTypeAttr = attribute(accessories, "accessory_type", "TEXT", true);

        long kb1 = product(accessories, amd, "Keychron K2 Pro", "ACTIVE", "2026-11-21");
        variant(kb1, "ACC-KB-1", "2450000", "2690000", 5, true);
        spec(kb1, null, accTypeAttr, "Bàn phím cơ", null);

        long kb2 = product(accessories, intel, "Logitech G Pro X TKL", "ACTIVE", "2026-11-22");
        variant(kb2, "ACC-KB-2", "4190000", "4490000", 5, true);
        spec(kb2, null, accTypeAttr, "  bàn phím cơ ", null);

        long mouse = product(accessories, intel, "Logitech G304", "ACTIVE", "2026-11-23");
        variant(mouse, "ACC-MS-1", "790000", "990000", 5, true);
        spec(mouse, null, accTypeAttr, "Chuột gaming", null);

        long untyped1 = product(accessories, amd, "Untyped Accessory 1", "ACTIVE", "2026-11-24");
        long untyped1Var = variant(untyped1, "ACC-UT-1", "200000", "250000", 5, true);
        // Variant-level accessory_type must not be treated as product-level accessory_type.
        spec(untyped1, untyped1Var, accTypeAttr, "Bàn phím cơ", null);

        long untyped2 = product(accessories, intel, "Untyped Accessory 2", "ACTIVE", "2026-11-25");
        variant(untyped2, "ACC-UT-2", "300000", "350000", 5, true);

        // Same product-level accessory_type -> allowed, and search exposes accessoryType
        var ok = service.compareProducts(List.of(kb1, kb2));
        assertEquals(2, ok.products().size());
        var searchResult = search("categoryId", String.valueOf(accessories));
        assertEquals("Bàn phím cơ", item(searchResult, kb1).accessoryType());
        assertEquals(null, item(searchResult, untyped1).accessoryType());

        // Different accessory_type -> 422 CAT_COMPARE_DIFFERENT_CATEGORY
        var diffType = assertThrows(BusinessException.class, () -> service.compareProducts(List.of(kb1, mouse)));
        assertEquals(ErrorCode.CAT_COMPARE_DIFFERENT_CATEGORY, diffType.code());

        // One missing product-level accessory_type (even with variant-level spec) -> 422
        var oneMissing = assertThrows(BusinessException.class, () -> service.compareProducts(List.of(kb1, untyped1)));
        assertEquals(ErrorCode.CAT_COMPARE_DIFFERENT_CATEGORY, oneMissing.code());

        // Both missing product-level accessory_type -> 422
        var bothMissing = assertThrows(BusinessException.class, () -> service.compareProducts(List.of(untyped1, untyped2)));
        assertEquals(ErrorCode.CAT_COMPARE_DIFFERENT_CATEGORY, bothMissing.code());
    }
}
