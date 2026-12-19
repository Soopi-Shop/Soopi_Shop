package vn.soopishop.product;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

/** Public catalog read models — API-CAT-01..03 and API-PROD-01 (SOOPI-API-CON-01, Bảng 8, 21, 22). */
public final class ProductSearchDtos {
    private ProductSearchDtos() {}

    /** One row of API-PROD-01 {@code data.items}. Prices cover only the variants that matched the filters. */
    public record ProductSummary(long id, String name, String slug, long categoryId, String categoryName,
                                 long brandId, String brandName, String conditionType, String status,
                                 BigDecimal minSalePrice, BigDecimal minListPrice, String primaryImageUrl,
                                 BigDecimal avgRating, int reviewCount, boolean inStock, OffsetDateTime createdAt,
                                 long soldCount, String accessoryType) {
        public ProductSummary(long id, String name, String slug, long categoryId, String categoryName,
                              long brandId, String brandName, String conditionType, String status,
                              BigDecimal minSalePrice, BigDecimal minListPrice, String primaryImageUrl,
                              BigDecimal avgRating, int reviewCount, boolean inStock, OffsetDateTime createdAt,
                              long soldCount) {
            this(id, name, slug, categoryId, categoryName, brandId, brandName, conditionType, status,
                    minSalePrice, minListPrice, primaryImageUrl, avgRating, reviewCount, inStock, createdAt,
                    soldCount, null);
        }
    }

    public record ProductList(List<ProductSummary> items) {}

    public record CategoryItem(long id, Long parentId, String name, String slug, String description) {}

    public record BrandItem(long id, String name, String slug, String logoUrl, long productCount) {}

    /** {@code value} is what the client sends back in {@code specs[code]}; {@code label} is for display. */
    public record SpecOption(String value, String label, long productCount) {}

    public record SpecAttributeItem(long id, String code, String name, String unit, String dataType,
                                    int displayOrder, BigDecimal minValue, BigDecimal maxValue,
                                    List<SpecOption> options) {}

    public record VariantItem(long id, String sku, String variantName, BigDecimal listPrice, BigDecimal salePrice,
                              int stockQuantity, int lowStockThreshold, boolean active) {}

    public record ImageItem(long id, Long variantId, String imageUrl, boolean primaryImage, int sortOrder) {}

    public record SpecificationItem(long id, Long variantId, long specAttributeId, String attributeName,
                                    String attributeCode, String unit, String valueText, BigDecimal valueNumber) {}

    public record ProductDetailItem(long id, String name, String slug, String description, int warrantyMonths,
                                    String conditionType, String status, BigDecimal avgRating, int reviewCount,
                                    long categoryId, String categoryName, long brandId, String brandName,
                                    List<VariantItem> variants, List<ImageItem> images,
                                    List<SpecificationItem> specifications) {}

    public record ReviewItem(long id, String reviewerName, int rating, String comment,
                             boolean verifiedPurchase, OffsetDateTime createdAt) {}

    public record ReviewList(List<ReviewItem> items) {}

    public record CompareProductItem(long id, String name, String slug, long brandId, String brandName,
                                     String conditionType, int warrantyMonths, BigDecimal avgRating, int reviewCount,
                                     String primaryImageUrl, boolean inStock, List<VariantItem> variants,
                                     List<SpecificationItem> specifications) {}

    public record CompareAttributeRow(long specAttributeId, String code, String name, String unit, int displayOrder) {}

    public record CompareResult(long categoryId, String categoryName, List<CompareProductItem> products,
                                List<CompareAttributeRow> attributes) {}
}
