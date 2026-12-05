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
                                 BigDecimal avgRating, int reviewCount, boolean inStock, OffsetDateTime createdAt) {}

    public record ProductList(List<ProductSummary> items) {}

    public record CategoryItem(long id, Long parentId, String name, String slug, String description) {}

    public record BrandItem(long id, String name, String slug, String logoUrl, long productCount) {}

    /** {@code value} is what the client sends back in {@code specs[code]}; {@code label} is for display. */
    public record SpecOption(String value, String label, long productCount) {}

    public record SpecAttributeItem(long id, String code, String name, String unit, String dataType,
                                    int displayOrder, BigDecimal minValue, BigDecimal maxValue,
                                    List<SpecOption> options) {}
}
