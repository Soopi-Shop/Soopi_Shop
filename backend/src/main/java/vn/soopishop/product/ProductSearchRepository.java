package vn.soopishop.product;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static vn.soopishop.product.ProductSearchDtos.*;

/**
 * Read-only SQL for the public catalog (BF-02).
 *
 * <p>A product is visible when it is not {@code INACTIVE}, its category and brand are active and it has at least
 * one active variant. Price, stock, keyword-by-SKU and spec filters are evaluated per variant, so
 * {@code minSalePrice} always comes from a variant that satisfies every filter at once (BR-CAT-01).</p>
 */
@Repository
public class ProductSearchRepository {

    /** Spec filter attribute as stored in {@code category_spec_attributes}. */
    public record AttributeRow(long id, String code, String name, String unit, String dataType, boolean filterable,
                               int displayOrder) {}

    public record SearchPage(List<ProductSummary> items, long totalElements) {}

    private static final RowMapper<AttributeRow> ATTRIBUTE = (rs, i) -> new AttributeRow(
            rs.getLong("id"), rs.getString("code"), rs.getString("name"), rs.getString("unit"),
            rs.getString("data_type"), rs.getBoolean("is_filterable"), rs.getInt("display_order"));

    private final JdbcClient jdbc;

    public ProductSearchRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public SearchPage search(ProductSearchCriteria criteria, List<SpecFilter> specs) {
        Map<String, Object> params = new HashMap<>();
        String matched = matchedCte(criteria, specs, params);
        String orderBy = switch (criteria.sort()) {
            case FEATURED -> "sold_count DESC, p.review_count DESC, p.avg_rating DESC, p.id DESC";
            case NEWEST -> "p.created_at DESC, p.id DESC";
            case PRICE_ASC -> "m.min_sale_price ASC, p.id ASC";
            case PRICE_DESC -> "m.min_sale_price DESC, p.id DESC";
            case RATING_DESC -> "p.avg_rating DESC, p.review_count DESC, p.id DESC";
        };
        params.put("limit", criteria.size());
        params.put("offset", criteria.offset());

        String sql = matched + """
                SELECT p.id, p.name, p.slug, p.category_id, c.name AS category_name, p.brand_id, b.name AS brand_name,
                       p.condition_type, p.status, m.min_sale_price, m.min_list_price, m.in_stock,
                       p.avg_rating, p.review_count, p.created_at,
                       (SELECT i.image_url FROM product_images i
                         WHERE i.product_id = p.id
                         ORDER BY i.is_primary DESC, i.sort_order, i.id LIMIT 1) AS primary_image_url,
                       COALESCE((SELECT SUM(oi.quantity)
                                 FROM order_items oi
                                 JOIN orders o ON o.id = oi.order_id
                                 WHERE oi.product_id = p.id AND o.status = 'COMPLETED'), 0) AS sold_count,
                       (SELECT ps.value_text
                        FROM product_specifications ps
                        JOIN category_spec_attributes csa ON csa.id = ps.spec_attribute_id
                        WHERE ps.product_id = p.id
                          AND ps.variant_id IS NULL
                          AND csa.code = 'accessory_type'
                        ORDER BY ps.id ASC LIMIT 1) AS accessory_type,
                       COUNT(*) OVER () AS total_elements
                FROM matched m
                JOIN products p ON p.id = m.product_id
                JOIN categories c ON c.id = p.category_id
                JOIN brands b ON b.id = p.brand_id
                ORDER BY %s
                LIMIT :limit OFFSET :offset
                """.formatted(orderBy);

        long[] total = {-1};
        List<ProductSummary> items = jdbc.sql(sql).params(params).query((rs, i) -> {
            total[0] = rs.getLong("total_elements");
            return new ProductSummary(rs.getLong("id"), rs.getString("name"), rs.getString("slug"),
                    rs.getLong("category_id"), rs.getString("category_name"), rs.getLong("brand_id"),
                    rs.getString("brand_name"), rs.getString("condition_type"), rs.getString("status"),
                    rs.getBigDecimal("min_sale_price"), rs.getBigDecimal("min_list_price"),
                    rs.getString("primary_image_url"), rs.getBigDecimal("avg_rating"), rs.getInt("review_count"),
                    rs.getBoolean("in_stock"), rs.getObject("created_at", OffsetDateTime.class),
                    rs.getLong("sold_count"), rs.getString("accessory_type"));
        }).list();

        if (total[0] < 0) {
            // Past the last page (or nothing matched): the window count is unavailable, so count separately.
            total[0] = criteria.page() == 0 ? 0
                    : jdbc.sql(matched + "SELECT COUNT(*) FROM matched").params(params).query(Long.class).single();
        }
        return new SearchPage(items, total[0]);
    }

    /**
     * Builds {@code WITH [RECURSIVE category_tree AS (...),] matched AS (...)} — one row per visible product with
     * aggregates over its variants that satisfy every variant-level filter.
     */
    private String matchedCte(ProductSearchCriteria criteria, List<SpecFilter> specs, Map<String, Object> params) {
        StringBuilder sql = new StringBuilder("WITH ");
        List<String> productConditions = new ArrayList<>(List.of(
                "p.status <> 'INACTIVE'", "c.is_active", "b.is_active"));
        List<String> variantConditions = new ArrayList<>(List.of("v.is_active"));

        if (criteria.categoryId() != null) {
            // Includes active sub-categories so a parent category lists its children's products.
            sql.append("""
                    RECURSIVE category_tree AS (
                        SELECT id FROM categories WHERE id = :categoryId AND is_active
                        UNION
                        SELECT child.id FROM categories child
                        JOIN category_tree parent ON child.parent_id = parent.id
                        WHERE child.is_active
                    ),
                    """);
            params.put("categoryId", criteria.categoryId());
            productConditions.add("p.category_id IN (SELECT id FROM category_tree)");
        }
        if (!criteria.brandIds().isEmpty()) {
            params.put("brandIds", criteria.brandIds());
            productConditions.add("p.brand_id IN (:brandIds)");
        }
        if (!criteria.keyword().isEmpty()) {
            params.put("keyword", "%" + escapeLike(criteria.keyword()) + "%");
            // Name OR SKU; both columns have pg_trgm GIN indexes (V2__integrity_hardening.sql).
            variantConditions.add("(p.name ILIKE :keyword ESCAPE '\\' OR v.sku ILIKE :keyword ESCAPE '\\')");
        }
        if (criteria.minPrice() != null) {
            params.put("minPrice", criteria.minPrice());
            variantConditions.add("v.sale_price >= :minPrice");
        }
        if (criteria.maxPrice() != null) {
            params.put("maxPrice", criteria.maxPrice());
            variantConditions.add("v.sale_price <= :maxPrice");
        }
        if (criteria.inStock()) {
            variantConditions.add("v.stock_quantity > 0");
        }
        for (int i = 0; i < specs.size(); i++) {
            variantConditions.add(specCondition(specs.get(i), "s" + i, params));
        }

        // The crossed-out list price is taken from the same SKU as the lowest sale price among the variants that
        // satisfy every filter (ties broken by variant id for a stable result).
        sql.append("""
                matched AS (
                    SELECT p.id AS product_id,
                           MIN(v.sale_price) AS min_sale_price,
                           (ARRAY_AGG(v.list_price ORDER BY v.sale_price, v.id))[1] AS min_list_price,
                           BOOL_OR(v.stock_quantity > 0) AS in_stock
                    FROM products p
                    JOIN categories c ON c.id = p.category_id
                    JOIN brands b ON b.id = p.brand_id
                    JOIN product_variants v ON v.product_id = p.id
                    WHERE %s
                      AND %s
                    GROUP BY p.id
                )
                """.formatted(String.join("\n      AND ", productConditions),
                String.join("\n      AND ", variantConditions)));
        return sql.toString();
    }

    /** A spec value may be stored on the product (variant_id NULL) or on this specific variant. */
    private static String specCondition(SpecFilter filter, String prefix, Map<String, Object> params) {
        params.put(prefix + "a", filter.attributeIds());
        String valueCondition;
        if (filter.numeric()) {
            List<String> ranges = new ArrayList<>();
            for (int r = 0; r < filter.ranges().size(); r++) {
                SpecFilter.Range range = filter.ranges().get(r);
                List<String> bounds = new ArrayList<>();
                if (range.min() != null) {
                    params.put(prefix + "min" + r, range.min());
                    bounds.add("ps.value_number >= :" + prefix + "min" + r);
                }
                if (range.max() != null) {
                    params.put(prefix + "max" + r, range.max());
                    bounds.add("ps.value_number <= :" + prefix + "max" + r);
                }
                ranges.add("(" + String.join(" AND ", bounds) + ")");
            }
            valueCondition = "(" + String.join(" OR ", ranges) + ")";
        } else {
            params.put(prefix + "t", filter.texts());
            valueCondition = "LOWER(TRIM(ps.value_text)) IN (:" + prefix + "t)";
        }
        return """
                EXISTS (SELECT 1 FROM product_specifications ps
                         WHERE ps.product_id = p.id AND ps.spec_attribute_id IN (:%sa)
                           AND (ps.variant_id IS NULL OR ps.variant_id = v.id)
                           AND %s)""".formatted(prefix, valueCondition);
    }

    static String escapeLike(String raw) {
        return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    public List<CategoryItem> activeCategories() {
        return jdbc.sql("""
                SELECT id, parent_id, name, slug, description FROM categories
                WHERE is_active ORDER BY parent_id NULLS FIRST, name, id
                """).query((rs, i) -> new CategoryItem(rs.getLong("id"), (Long) rs.getObject("parent_id"),
                rs.getString("name"), rs.getString("slug"), rs.getString("description"))).list();
    }

    /** Active brands; with a category, only brands that have visible products in it (and its children). */
    public List<BrandItem> activeBrands(Long categoryId) {
        String categoryFilter = categoryId == null ? "" : """
                  AND p.category_id IN (
                      WITH RECURSIVE category_tree AS (
                          SELECT id FROM categories WHERE id = :categoryId AND is_active
                          UNION
                          SELECT child.id FROM categories child
                          JOIN category_tree parent ON child.parent_id = parent.id WHERE child.is_active)
                      SELECT id FROM category_tree)
                """;
        String sql = """
                SELECT b.id, b.name, b.slug, b.logo_url, COUNT(DISTINCT p.id) AS product_count
                FROM brands b
                LEFT JOIN products p ON p.brand_id = b.id AND p.status <> 'INACTIVE'
                  AND EXISTS (SELECT 1 FROM categories c WHERE c.id = p.category_id AND c.is_active)
                  AND EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active)
                %s
                WHERE b.is_active
                GROUP BY b.id
                %s
                ORDER BY b.name, b.id
                """.formatted(categoryFilter, categoryId == null ? "" : "HAVING COUNT(DISTINCT p.id) > 0");
        var spec = jdbc.sql(sql);
        if (categoryId != null) spec = spec.param("categoryId", categoryId);
        return spec.query((rs, i) -> new BrandItem(rs.getLong("id"), rs.getString("name"), rs.getString("slug"),
                rs.getString("logo_url"), rs.getLong("product_count"))).list();
    }

    /**
     * Attributes of an active category and of its active sub-categories (whose products the category lists),
     * nearest category first, then display order.
     */
    public List<AttributeRow> attributes(long categoryId) {
        return jdbc.sql("""
                WITH RECURSIVE category_tree(id, depth) AS (
                    SELECT id, 0 FROM categories WHERE id = :categoryId AND is_active
                    UNION ALL
                    SELECT child.id, parent.depth + 1 FROM categories child
                    JOIN category_tree parent ON child.parent_id = parent.id
                    WHERE child.is_active AND parent.depth < 20
                )
                SELECT a.id, a.code, a.name, a.unit, a.data_type, a.is_filterable, a.display_order
                FROM category_spec_attributes a
                JOIN (SELECT id, MIN(depth) AS depth FROM category_tree GROUP BY id) t ON t.id = a.category_id
                ORDER BY t.depth, a.display_order, a.id
                """).param("categoryId", categoryId).query(ATTRIBUTE).list();
    }

    /**
     * Facet values per attribute group ({@code groups}: attribute id -> id of the group it is reported under).
     * Values are normalised before counting (numbers by {@code value_number}, text by trimmed lower case), so a
     * product whose SKUs store "16 GB" and "16GB" is counted once.
     */
    public List<FacetRow> facetValues(Map<Long, Long> numberGroups, Map<Long, Long> textGroups) {
        List<FacetRow> rows = new ArrayList<>();
        if (!numberGroups.isEmpty()) {
            rows.addAll(facetQuery(numberGroups, "ps.value_number", "ps.value_number IS NOT NULL"));
        }
        if (!textGroups.isEmpty()) {
            rows.addAll(facetQuery(textGroups, "LOWER(TRIM(ps.value_text))", "TRIM(ps.value_text) <> ''"));
        }
        return rows;
    }

    private List<FacetRow> facetQuery(Map<Long, Long> groups, String valueKey, String valueCondition) {
        // Ids come from the database as longs, so inlining them in the CASE is injection-safe.
        StringBuilder groupExpr = new StringBuilder("CASE ps.spec_attribute_id");
        groups.forEach((id, group) -> groupExpr.append(" WHEN ").append(id).append(" THEN ").append(group));
        groupExpr.append(" END");
        String sql = """
                SELECT %1$s AS group_id, %2$s AS value_key, MIN(TRIM(ps.value_text)) AS label,
                       MIN(ps.value_number) AS value_number, COUNT(DISTINCT ps.product_id) AS product_count
                FROM product_specifications ps
                JOIN products p ON p.id = ps.product_id AND p.status <> 'INACTIVE'
                JOIN categories c ON c.id = p.category_id AND c.is_active
                JOIN brands b ON b.id = p.brand_id AND b.is_active
                WHERE ps.spec_attribute_id IN (:ids)
                  AND %3$s
                  AND EXISTS (SELECT 1 FROM product_variants v
                               WHERE v.product_id = p.id AND v.is_active
                                 AND (ps.variant_id IS NULL OR v.id = ps.variant_id))
                GROUP BY 1, 2
                ORDER BY 1, MIN(ps.value_number) NULLS LAST, 2
                """.formatted(groupExpr, valueKey, valueCondition);
        return jdbc.sql(sql).param("ids", List.copyOf(groups.keySet())).query((rs, i) -> new FacetRow(
                rs.getLong("group_id"), rs.getString("label"), rs.getBigDecimal("value_number"),
                rs.getLong("product_count"))).list();
    }

    public record FacetRow(long attributeId, String valueText, BigDecimal valueNumber, long productCount) {}

    public record ReviewPage(List<ReviewItem> items, long totalElements) {}

    private record ProductHeader(long id, String name, String slug, String description, int warrantyMonths,
                                 String conditionType, String status, BigDecimal avgRating, int reviewCount,
                                 long categoryId, String categoryName, long brandId, String brandName) {}

    private record LookupKey(String condition, Long idValue, String slugValue) {}

    private static Optional<LookupKey> resolveLookupKey(String idOrSlug) {
        if (idOrSlug == null || idOrSlug.isBlank()) {
            return Optional.empty();
        }
        String trimmed = idOrSlug.trim();
        if (trimmed.matches("\\d+")) {
            try {
                long id = Long.parseLong(trimmed);
                if (id > 0) {
                    return Optional.of(new LookupKey(
                            "(p.id = :idKey OR p.slug = :slugKey)", id, trimmed));
                }
            } catch (NumberFormatException ignored) {
                // Fall through to slug lookup
            }
        }
        return Optional.of(new LookupKey("p.slug = :slugKey", null, trimmed));
    }

    public Optional<ProductDetailItem> findProductDetail(String idOrSlug) {
        var keyOpt = resolveLookupKey(idOrSlug);
        if (keyOpt.isEmpty()) {
            return Optional.empty();
        }
        LookupKey lookup = keyOpt.get();

        String orderBy = lookup.idValue() != null ? "ORDER BY (p.slug = :slugKey) DESC LIMIT 1" : "LIMIT 1";
        String productSql = """
                SELECT p.id, p.name, p.slug, p.description, p.warranty_months, p.condition_type, p.status,
                       p.avg_rating, p.review_count, c.id AS category_id, c.name AS category_name,
                       b.id AS brand_id, b.name AS brand_name
                FROM products p
                JOIN categories c ON c.id = p.category_id AND c.is_active
                JOIN brands b ON b.id = p.brand_id AND b.is_active
                WHERE %s
                  AND p.status <> 'INACTIVE'
                  AND EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active)
                %s
                """.formatted(lookup.condition(), orderBy);

        var querySpec = jdbc.sql(productSql).param("slugKey", lookup.slugValue());
        if (lookup.idValue() != null) {
            querySpec = querySpec.param("idKey", lookup.idValue());
        }
        var productOpt = querySpec.query((rs, i) -> new ProductHeader(
                rs.getLong("id"), rs.getString("name"), rs.getString("slug"), rs.getString("description"),
                rs.getInt("warranty_months"), rs.getString("condition_type"), rs.getString("status"),
                rs.getBigDecimal("avg_rating"), rs.getInt("review_count"),
                rs.getLong("category_id"), rs.getString("category_name"),
                rs.getLong("brand_id"), rs.getString("brand_name")
        )).optional();

        if (productOpt.isEmpty()) {
            return Optional.empty();
        }
        ProductHeader p = productOpt.get();
        long productId = p.id();

        List<VariantItem> variants = jdbc.sql("""
                SELECT id, sku, variant_name, list_price, sale_price, stock_quantity, low_stock_threshold, is_active
                FROM product_variants
                WHERE product_id = :productId AND is_active = TRUE
                ORDER BY (stock_quantity > 0) DESC, sale_price ASC, id ASC
                """).param("productId", productId).query((rs, i) -> new VariantItem(
                rs.getLong("id"), rs.getString("sku"), rs.getString("variant_name"),
                rs.getBigDecimal("list_price"), rs.getBigDecimal("sale_price"),
                rs.getInt("stock_quantity"), rs.getInt("low_stock_threshold"), rs.getBoolean("is_active")
        )).list();

        List<ImageItem> images = jdbc.sql("""
                SELECT id, variant_id, image_url, is_primary AS primary_image, sort_order
                FROM product_images
                WHERE product_id = :productId
                  AND (variant_id IS NULL OR EXISTS (
                      SELECT 1 FROM product_variants v WHERE v.id = variant_id AND v.is_active))
                ORDER BY is_primary DESC, sort_order ASC, id ASC
                """).param("productId", productId).query((rs, i) -> new ImageItem(
                rs.getLong("id"), rs.getObject("variant_id", Long.class), rs.getString("image_url"),
                rs.getBoolean("primary_image"), rs.getInt("sort_order")
        )).list();

        List<SpecificationItem> specs = jdbc.sql("""
                SELECT ps.id, ps.variant_id, ps.spec_attribute_id, csa.name AS attribute_name,
                       csa.code AS attribute_code, csa.unit, ps.value_text, ps.value_number
                FROM product_specifications ps
                JOIN category_spec_attributes csa ON csa.id = ps.spec_attribute_id
                WHERE ps.product_id = :productId
                  AND (ps.variant_id IS NULL OR EXISTS (
                      SELECT 1 FROM product_variants v WHERE v.id = ps.variant_id AND v.is_active))
                ORDER BY csa.display_order ASC, ps.id ASC
                """).param("productId", productId).query((rs, i) -> new SpecificationItem(
                rs.getLong("id"), rs.getObject("variant_id", Long.class), rs.getLong("spec_attribute_id"),
                rs.getString("attribute_name"), rs.getString("attribute_code"), rs.getString("unit"),
                rs.getString("value_text"), rs.getBigDecimal("value_number")
        )).list();

        return Optional.of(new ProductDetailItem(
                p.id(), p.name(), p.slug(), p.description(), p.warrantyMonths(), p.conditionType(), p.status(),
                p.avgRating(), p.reviewCount(), p.categoryId(), p.categoryName(), p.brandId(), p.brandName(),
                variants, images, specs
        ));
    }

    public Optional<Long> findProductIdByIdOrSlug(String idOrSlug) {
        var keyOpt = resolveLookupKey(idOrSlug);
        if (keyOpt.isEmpty()) {
            return Optional.empty();
        }
        LookupKey lookup = keyOpt.get();
        String orderBy = lookup.idValue() != null ? "ORDER BY (p.slug = :slugKey) DESC LIMIT 1" : "LIMIT 1";
        var querySpec = jdbc.sql("""
                SELECT p.id FROM products p
                JOIN categories c ON c.id = p.category_id AND c.is_active
                JOIN brands b ON b.id = p.brand_id AND b.is_active
                WHERE %s
                  AND p.status <> 'INACTIVE'
                  AND EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active)
                %s
                """.formatted(lookup.condition(), orderBy))
                .param("slugKey", lookup.slugValue());
        if (lookup.idValue() != null) {
            querySpec = querySpec.param("idKey", lookup.idValue());
        }
        return querySpec.query(Long.class).optional();
    }

    public ReviewPage findProductReviews(long productId, int page, int size) {
        long total = jdbc.sql("""
                SELECT COUNT(*) FROM reviews WHERE product_id = :productId AND is_visible = TRUE
                """).param("productId", productId).query(Long.class).single();
        if (total == 0) {
            return new ReviewPage(List.of(), 0);
        }

        List<ReviewItem> items = jdbc.sql("""
                SELECT r.id, COALESCE(NULLIF(TRIM(u.full_name), ''), 'Khách hàng') AS reviewer_name,
                       r.rating, r.comment, r.is_verified_purchase, r.created_at
                FROM reviews r
                JOIN users u ON u.id = r.user_id
                WHERE r.product_id = :productId AND r.is_visible = TRUE
                ORDER BY r.created_at DESC, r.id DESC
                LIMIT :limit OFFSET :offset
                """)
                .param("productId", productId)
                .param("limit", size)
                .param("offset", (long) page * size)
                .query((rs, i) -> new ReviewItem(
                        rs.getLong("id"), rs.getString("reviewer_name"), rs.getInt("rating"),
                        rs.getString("comment"), rs.getBoolean("is_verified_purchase"),
                        rs.getObject("created_at", java.time.OffsetDateTime.class)
                )).list();

        return new ReviewPage(items, total);
    }

    public record CompareProductRow(long id, String name, String slug, long categoryId, String categoryName,
                                    long brandId, String brandName, String conditionType, int warrantyMonths,
                                    BigDecimal avgRating, int reviewCount, String primaryImageUrl,
                                    List<VariantItem> variants, List<CompareSpecRow> specifications) {}

    public record CompareSpecRow(long id, long productId, Long variantId, long specAttributeId, String code,
                                 String name, String unit, int displayOrder, String valueText,
                                 BigDecimal valueNumber) {}

    public record CompareLookupResult(Status status, List<CompareProductRow> rows) {
        public enum Status { OK, NOT_FOUND, DIFFERENT_CATEGORY, DIFFERENT_ACCESSORY_TYPE }
    }

    public CompareLookupResult findProductsForComparison(List<Long> productIds) {
        if (productIds == null || productIds.isEmpty()) {
            return new CompareLookupResult(CompareLookupResult.Status.NOT_FOUND, List.of());
        }
        List<ProductHeader> headers = jdbc.sql("""
                SELECT p.id, p.name, p.slug, p.description, p.warranty_months, p.condition_type, p.status,
                       p.avg_rating, p.review_count, c.id AS category_id, c.name AS category_name,
                       b.id AS brand_id, b.name AS brand_name
                FROM products p
                JOIN categories c ON c.id = p.category_id AND c.is_active
                JOIN brands b ON b.id = p.brand_id AND b.is_active
                WHERE p.id IN (:ids)
                  AND p.status <> 'INACTIVE'
                  AND EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active)
                """).param("ids", productIds).query((rs, i) -> new ProductHeader(
                rs.getLong("id"), rs.getString("name"), rs.getString("slug"), rs.getString("description"),
                rs.getInt("warranty_months"), rs.getString("condition_type"), rs.getString("status"),
                rs.getBigDecimal("avg_rating"), rs.getInt("review_count"),
                rs.getLong("category_id"), rs.getString("category_name"),
                rs.getLong("brand_id"), rs.getString("brand_name")
        )).list();

        if (headers.size() != productIds.size()) {
            return new CompareLookupResult(CompareLookupResult.Status.NOT_FOUND, List.of());
        }
        long firstCategoryId = headers.get(0).categoryId();
        if (!headers.stream().allMatch(h -> h.categoryId() == firstCategoryId)) {
            return new CompareLookupResult(CompareLookupResult.Status.DIFFERENT_CATEGORY, List.of());
        }

        record VariantWithProduct(long productId, VariantItem variant) {}
        Map<Long, List<VariantItem>> variantsByProduct = jdbc.sql("""
                SELECT product_id, id, sku, variant_name, list_price, sale_price, stock_quantity, low_stock_threshold, is_active
                FROM product_variants
                WHERE product_id IN (:ids) AND is_active = TRUE
                ORDER BY (stock_quantity > 0) DESC, sale_price ASC, id ASC
                """).param("ids", productIds).query((rs, i) -> new VariantWithProduct(
                rs.getLong("product_id"),
                new VariantItem(
                        rs.getLong("id"), rs.getString("sku"), rs.getString("variant_name"),
                        rs.getBigDecimal("list_price"), rs.getBigDecimal("sale_price"),
                        rs.getInt("stock_quantity"), rs.getInt("low_stock_threshold"), rs.getBoolean("is_active")
                ))).list().stream().collect(java.util.stream.Collectors.groupingBy(
                VariantWithProduct::productId,
                java.util.stream.Collectors.mapping(VariantWithProduct::variant, java.util.stream.Collectors.toList())));

        record PrimaryImg(long productId, String url) {}
        Map<Long, String> imageByProduct = new java.util.LinkedHashMap<>();
        jdbc.sql("""
                SELECT DISTINCT ON (product_id) product_id, image_url
                FROM product_images
                WHERE product_id IN (:ids)
                  AND (variant_id IS NULL OR EXISTS (
                      SELECT 1 FROM product_variants v WHERE v.id = variant_id AND v.is_active))
                ORDER BY product_id, is_primary DESC, sort_order ASC, id ASC
                """).param("ids", productIds).query((rs, i) -> new PrimaryImg(
                rs.getLong("product_id"), rs.getString("image_url")
        )).list().forEach(img -> imageByProduct.put(img.productId(), img.url()));

        Map<Long, List<CompareSpecRow>> specsByProduct = jdbc.sql("""
                SELECT ps.id, ps.product_id, ps.variant_id, ps.spec_attribute_id, csa.code, csa.name,
                       csa.unit, csa.display_order, ps.value_text, ps.value_number
                FROM product_specifications ps
                JOIN category_spec_attributes csa ON csa.id = ps.spec_attribute_id
                WHERE ps.product_id IN (:ids)
                  AND (ps.variant_id IS NULL OR EXISTS (
                      SELECT 1 FROM product_variants v WHERE v.id = ps.variant_id AND v.is_active))
                ORDER BY csa.display_order ASC, ps.id ASC
                """).param("ids", productIds).query((rs, i) -> new CompareSpecRow(
                rs.getLong("id"), rs.getLong("product_id"), rs.getObject("variant_id", Long.class),
                rs.getLong("spec_attribute_id"), rs.getString("code"), rs.getString("name"),
                rs.getString("unit"), rs.getInt("display_order"),
                rs.getString("value_text"), rs.getBigDecimal("value_number")
        )).list().stream().collect(java.util.stream.Collectors.groupingBy(CompareSpecRow::productId));

        if (hasMixedAccessoryTypes(headers.get(0).categoryName(), headers, specsByProduct)) {
            return new CompareLookupResult(CompareLookupResult.Status.DIFFERENT_ACCESSORY_TYPE, List.of());
        }

        Map<Long, ProductHeader> byId = new java.util.LinkedHashMap<>();
        headers.forEach(h -> byId.put(h.id(), h));

        List<CompareProductRow> result = new ArrayList<>();
        for (Long id : productIds) {
            ProductHeader h = byId.get(id);
            if (h != null) {
                result.add(new CompareProductRow(
                        h.id(), h.name(), h.slug(), h.categoryId(), h.categoryName(),
                        h.brandId(), h.brandName(), h.conditionType(), h.warrantyMonths(),
                        h.avgRating(), h.reviewCount(), imageByProduct.get(h.id()),
                        variantsByProduct.getOrDefault(h.id(), List.of()),
                        specsByProduct.getOrDefault(h.id(), List.of())
                ));
            }
        }
        return new CompareLookupResult(CompareLookupResult.Status.OK, result);
    }

    private static boolean hasMixedAccessoryTypes(String categoryName, List<ProductHeader> headers,
                                                Map<Long, List<CompareSpecRow>> specsByProduct) {
        boolean accessoryCategory = isAccessoryCategoryName(categoryName);
        boolean anyHasAccessoryType = headers.stream().anyMatch(h -> extractAccessoryType(specsByProduct.get(h.id())) != null);
        if (!accessoryCategory && !anyHasAccessoryType) {
            return false;
        }
        String expectedType = null;
        for (ProductHeader h : headers) {
            String type = extractAccessoryType(specsByProduct.get(h.id()));
            if (type == null) {
                return true;
            }
            if (expectedType == null) {
                expectedType = type;
            } else if (!expectedType.equals(type)) {
                return true;
            }
        }
        return false;
    }

    private static String extractAccessoryType(List<CompareSpecRow> specs) {
        if (specs == null || specs.isEmpty()) return null;
        return specs.stream()
                .filter(s -> s.variantId() == null
                        && "accessory_type".equalsIgnoreCase(s.code())
                        && s.valueText() != null)
                .map(s -> s.valueText().trim().replaceAll("\\s+", " ").toLowerCase(java.util.Locale.ROOT))
                .filter(v -> !v.isEmpty())
                .findFirst()
                .orElse(null);
    }

    private static boolean isAccessoryCategoryName(String name) {
        if (name == null) return false;
        String stripped = name.replaceAll("\\s*\\([^)]*\\)", "").trim();
        String normalized = java.text.Normalizer.normalize(stripped, java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(java.util.Locale.ROOT)
                .trim();
        return "phu kien".equals(normalized);
    }
}
