package vn.soopishop.catalog;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.hibernate.validator.constraints.URL;
import java.math.BigDecimal;
import java.util.List;

public final class CatalogDtos {
    private CatalogDtos() {}
    public record Category(long id, Long parentId, String name, String slug, String description, boolean active, long productCount) {}
    public record Brand(long id, String name, String slug, String logoUrl, boolean active, long productCount) {}
    public record Attribute(long id, long categoryId, String name, String code, String unit,
                            String dataType, boolean filterable, int displayOrder) {}
    public record Product(long id, long categoryId, long brandId, String name, String slug, String description,
                          int warrantyMonths, String conditionType, String status, BigDecimal avgRating, int reviewCount) {}
    public record Variant(long id, long productId, String sku, String variantName, BigDecimal listPrice,
                          BigDecimal salePrice, int stockQuantity, int lowStockThreshold, boolean active) {}
    public record Image(long id, long productId, Long variantId, String imageUrl, boolean primaryImage, int sortOrder) {}
    public record Specification(long id, long productId, Long variantId, long specAttributeId,
                                String valueText, BigDecimal valueNumber) {}
    public record ProductDetail(Product product, List<Variant> variants, List<Image> images,
                                List<Specification> specifications) {}
    public record ProductPage(List<Product> items, int page, int size, long totalElements, long totalPages) {}

    public record CategoryInput(@Positive Long parentId, @NotBlank @Size(max = 150) String name,
            @NotBlank @Size(max = 150) @Pattern(regexp = "[a-z0-9]+(?:-[a-z0-9]+)*") String slug,
            @Size(max = 10000) String description, @NotNull Boolean active) {}
    public record BrandInput(@NotBlank @Size(max = 150) String name,
            @NotBlank @Size(max = 150) @Pattern(regexp = "[a-z0-9]+(?:-[a-z0-9]+)*") String slug,
            @URL(protocol = "https") @Size(max = 2000) String logoUrl, @NotNull Boolean active) {}
    public record AttributeInput(@NotBlank @Size(max = 150) String name,
            @NotBlank @Size(max = 100) @Pattern(regexp = "[a-z][a-z0-9_]*") String code,
            @Size(max = 50) String unit, @NotNull @Pattern(regexp = "TEXT|NUMBER|BOOLEAN") String dataType,
            @NotNull Boolean filterable, @NotNull @Min(0) Integer displayOrder) {}
    public record ProductInput(@NotNull @Positive Long categoryId, @NotNull @Positive Long brandId,
            @NotBlank @Size(max = 255) String name,
            @NotBlank @Size(max = 255) @Pattern(regexp = "[a-z0-9]+(?:-[a-z0-9]+)*") String slug,
            @Size(max = 50000) String description, @NotNull @Min(0) Integer warrantyMonths,
            @NotNull @Pattern(regexp = "NEW_FULLBOX|TRAY") String conditionType,
            @NotNull @Pattern(regexp = "ACTIVE|OUT_OF_STOCK|INACTIVE") String status) {}
    public record VariantInput(@NotBlank @Size(max = 100) @Pattern(regexp = "[A-Za-z0-9][A-Za-z0-9._-]*") String sku,
            @NotBlank @Size(max = 255) String variantName,
            @NotNull @DecimalMin("0") @Digits(integer = 12, fraction = 2) BigDecimal listPrice,
            @NotNull @DecimalMin("0") @Digits(integer = 12, fraction = 2) BigDecimal salePrice,
            @NotNull @Min(0) Integer lowStockThreshold, @NotNull Boolean active) {}
    public record ImageInput(@Positive Long variantId, @NotBlank @URL(protocol = "https") @Size(max = 2000) String imageUrl,
                             @NotNull Boolean primaryImage, @NotNull @Min(0) Integer sortOrder) {}
    public record SpecificationInput(@Positive Long variantId, @NotNull @Positive Long specAttributeId,
                                      @NotBlank @Size(max = 4000) String valueText) {}
    public record ImagesInput(@NotNull @Size(max = 50) List<@NotNull @Valid ImageInput> items) {}
    public record SpecificationsInput(@NotNull @Size(max = 500) List<@NotNull @Valid SpecificationInput> items) {}
}
