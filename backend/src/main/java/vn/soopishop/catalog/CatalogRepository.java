package vn.soopishop.catalog;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.core.namedparam.SimplePropertySqlParameterSource;
import org.springframework.stereotype.Repository;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.HashMap;
import java.util.Map;
import static vn.soopishop.catalog.CatalogDtos.*;

@Repository
public class CatalogRepository {
    private final JdbcClient jdbc;
    private static final String CATEGORY = """
            SELECT c.id, c.parent_id, c.name, c.slug, c.description, c.is_active AS active,
                   (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
            FROM categories c
            """;
    private static final String BRAND = """
            SELECT b.id, b.name, b.slug, b.logo_url, b.is_active AS active,
                   (SELECT COUNT(*) FROM products p WHERE p.brand_id = b.id) AS product_count
            FROM brands b
            """;
    private static final String VARIANT = "SELECT id, product_id, sku, variant_name, list_price, sale_price, stock_quantity, low_stock_threshold, is_active AS active FROM product_variants";
    private static final String IMAGE = "SELECT id, product_id, variant_id, image_url, is_primary AS primary_image, sort_order FROM product_images";
    private static final String ATTRIBUTE = "SELECT id, category_id, name, code, unit, data_type, is_filterable AS filterable, display_order FROM category_spec_attributes";
    private static final String PRODUCT_FILTER = """
             WHERE (:query = '' OR POSITION(LOWER(:query) IN LOWER(p.name)) > 0
                    OR EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id
                               AND POSITION(LOWER(:query) IN LOWER(v.sku)) > 0))
               AND (:category = 0 OR p.category_id = :category) AND (:brand = 0 OR p.brand_id = :brand)
               AND (:status = '' OR p.status = :status)
            """;
    public CatalogRepository(JdbcClient jdbc) { this.jdbc = jdbc; }

    // JdbcClient does not allow mixing paramSource with individual param calls.
    // Flatten record properties into named params so resource IDs can be added safely.
    private static Map<String, Object> parameters(Record input) {
        var source = new SimplePropertySqlParameterSource(input);
        Map<String, Object> values = new HashMap<>();
        for (var component : input.getClass().getRecordComponents()) {
            values.put(component.getName(), source.getValue(component.getName()));
        }
        return values;
    }

    public void lockCatalog() {
        jdbc.sql("SELECT pg_advisory_xact_lock(301030)").query(rs -> { rs.next(); return true; });
    }
    public List<Category> categories() { return jdbc.sql(CATEGORY + " ORDER BY c.name, c.id").query(Category.class).list(); }
    public Optional<Category> category(long id) { return jdbc.sql(CATEGORY + " WHERE c.id = :id").param("id", id).query(Category.class).optional(); }
    public Category saveCategory(Long id, CategoryInput input) {
        long key = id == null ? jdbc.sql("""
                INSERT INTO categories (parent_id, name, slug, description, is_active)
                VALUES (:parentId, :name, :slug, :description, :active) RETURNING id
                """).params(parameters(input)).query(Long.class).single() : id;
        if (id != null) jdbc.sql("""
                UPDATE categories SET parent_id = :parentId, name = :name, slug = :slug, description = :description,
                is_active = :active, updated_at = NOW() WHERE id = :id
                """).params(parameters(input)).param("id", id).update();
        return category(key).orElseThrow();
    }
    public void hideCategory(long id) { jdbc.sql("UPDATE categories SET is_active = FALSE, updated_at = NOW() WHERE id = :id").param("id", id).update(); }
    public List<Brand> brands() { return jdbc.sql(BRAND + " ORDER BY b.name, b.id").query(Brand.class).list(); }
    public Optional<Brand> brand(long id) { return jdbc.sql(BRAND + " WHERE b.id = :id").param("id", id).query(Brand.class).optional(); }
    public Brand saveBrand(Long id, BrandInput input) {
        long key = id == null ? jdbc.sql("INSERT INTO brands (name, slug, logo_url, is_active) VALUES (:name, :slug, :logoUrl, :active) RETURNING id")
                .params(parameters(input)).query(Long.class).single() : id;
        if (id != null) jdbc.sql("UPDATE brands SET name = :name, slug = :slug, logo_url = :logoUrl, is_active = :active WHERE id = :id")
                .params(parameters(input)).param("id", id).update();
        return brand(key).orElseThrow();
    }
    public void hideBrand(long id) { jdbc.sql("UPDATE brands SET is_active = FALSE WHERE id = :id").param("id", id).update(); }
    public List<Attribute> attributes(long categoryId) {
        return jdbc.sql(ATTRIBUTE + " WHERE category_id = :id ORDER BY display_order, id")
                .param("id", categoryId).query(Attribute.class).list();
    }
    public Optional<Attribute> attribute(long id) {
        return jdbc.sql(ATTRIBUTE + " WHERE id = :id").param("id", id).query(Attribute.class).optional();
    }
    public Attribute saveAttribute(long categoryId, Long id, AttributeInput input) {
        long key = id == null ? jdbc.sql("""
                INSERT INTO category_spec_attributes (category_id, name, code, unit, data_type, is_filterable, display_order)
                VALUES (:categoryId, :name, :code, :unit, :dataType, :filterable, :displayOrder) RETURNING id
                """).params(parameters(input)).param("categoryId", categoryId).query(Long.class).single() : id;
        if (id != null) jdbc.sql("""
                UPDATE category_spec_attributes SET name = :name, code = :code, unit = :unit, data_type = :dataType,
                is_filterable = :filterable, display_order = :displayOrder WHERE id = :id
                """).params(parameters(input)).param("id", id).update();
        return attribute(key).orElseThrow();
    }
    public boolean attributeUsed(long id) {
        return jdbc.sql("SELECT EXISTS(SELECT 1 FROM product_specifications WHERE spec_attribute_id = :id)")
                .param("id", id).query(Boolean.class).single();
    }
    public void deleteAttribute(long id) { jdbc.sql("DELETE FROM category_spec_attributes WHERE id = :id").param("id", id).update(); }
    public ProductPage products(String query, long category, long brand, String status, int page, int size) {
        long count = jdbc.sql("SELECT COUNT(*) FROM products p" + PRODUCT_FILTER).param("query", query)
                .param("category", category).param("brand", brand).param("status", status).query(Long.class).single();
        List<Product> items = jdbc.sql("SELECT p.* FROM products p" + PRODUCT_FILTER + " ORDER BY p.created_at DESC, p.id DESC LIMIT :size OFFSET :offset")
                .param("query", query).param("category", category).param("brand", brand).param("status", status)
                .param("size", size).param("offset", (long) page * size).query(Product.class).list();
        return new ProductPage(items, page, size, count, (count + size - 1) / size);
    }
    public Optional<Product> product(long id) {
        return jdbc.sql("SELECT * FROM products WHERE id = :id").param("id", id).query(Product.class).optional();
    }
    public Product saveProduct(Long id, ProductInput input) {
        long key = id == null ? jdbc.sql("""
                INSERT INTO products (category_id, brand_id, name, slug, description, warranty_months, condition_type, status)
                VALUES (:categoryId, :brandId, :name, :slug, :description, :warrantyMonths, :conditionType, :status) RETURNING id
                """).params(parameters(input)).query(Long.class).single() : id;
        if (id != null) jdbc.sql("""
                UPDATE products SET category_id = :categoryId, brand_id = :brandId, name = :name, slug = :slug,
                description = :description, warranty_months = :warrantyMonths, condition_type = :conditionType,
                status = :status, updated_at = NOW() WHERE id = :id
                """).params(parameters(input)).param("id", id).update();
        return product(key).orElseThrow();
    }
    public void hideProduct(long id) { jdbc.sql("UPDATE products SET status = 'INACTIVE', updated_at = NOW() WHERE id = :id").param("id", id).update(); }
    public List<Variant> variants(long productId) {
        return jdbc.sql(VARIANT + " WHERE product_id = :id ORDER BY id").param("id", productId).query(Variant.class).list();
    }
    public Optional<Variant> variant(long id) {
        return jdbc.sql(VARIANT + " WHERE id = :id").param("id", id).query(Variant.class).optional();
    }
    public Variant saveVariant(long productId, Long id, VariantInput input) {
        long key = id == null ? jdbc.sql("""
                INSERT INTO product_variants (product_id, sku, variant_name, list_price, sale_price, low_stock_threshold, is_active)
                VALUES (:productId, :sku, :variantName, :listPrice, :salePrice, :lowStockThreshold, :active) RETURNING id
                """).params(parameters(input)).param("productId", productId).query(Long.class).single() : id;
        if (id != null) jdbc.sql("""
                UPDATE product_variants SET sku = :sku, variant_name = :variantName, list_price = :listPrice,
                sale_price = :salePrice, low_stock_threshold = :lowStockThreshold, is_active = :active,
                updated_at = NOW() WHERE id = :id
                """).params(parameters(input)).param("id", id).update();
        return variant(key).orElseThrow();
    }
    public boolean skuExists(String sku, Long exceptId) {
        return jdbc.sql("SELECT EXISTS(SELECT 1 FROM product_variants WHERE LOWER(sku) = LOWER(:sku) AND id <> :id)")
                .param("sku", sku).param("id", exceptId == null ? 0 : exceptId).query(Boolean.class).single();
    }
    public void hideVariant(long id) { jdbc.sql("UPDATE product_variants SET is_active = FALSE, updated_at = NOW() WHERE id = :id").param("id", id).update(); }
    public List<Image> images(long productId) {
        return jdbc.sql(IMAGE + " WHERE product_id = :id ORDER BY sort_order, id").param("id", productId).query(Image.class).list();
    }
    public void clearImages(long productId) { jdbc.sql("DELETE FROM product_images WHERE product_id = :id").param("id", productId).update(); }
    public void addImage(long productId, ImageInput input) {
        jdbc.sql("""
                INSERT INTO product_images (product_id, variant_id, image_url, is_primary, sort_order)
                VALUES (:productId, :variantId, :imageUrl, :primaryImage, :sortOrder)
                """).params(parameters(input)).param("productId", productId).update();
    }
    public List<Specification> specifications(long productId) {
        return jdbc.sql("SELECT * FROM product_specifications WHERE product_id = :id ORDER BY id")
                .param("id", productId).query(Specification.class).list();
    }
    public void clearSpecifications(long productId) { jdbc.sql("DELETE FROM product_specifications WHERE product_id = :id").param("id", productId).update(); }
    public void addSpecification(long productId, SpecificationInput input, BigDecimal number) {
        jdbc.sql("""
                INSERT INTO product_specifications (product_id, variant_id, spec_attribute_id, value_text, value_number)
                VALUES (:productId, :variantId, :specAttributeId, :valueText, :number)
                """).params(parameters(input)).param("productId", productId).param("number", number).update();
    }
}
