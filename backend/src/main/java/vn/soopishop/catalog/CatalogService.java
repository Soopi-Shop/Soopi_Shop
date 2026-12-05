package vn.soopishop.catalog;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import java.math.BigDecimal;
import java.util.*;
import static vn.soopishop.catalog.CatalogDtos.*;

@Service
@Transactional
public class CatalogService {
    private final CatalogRepository catalog;
    public CatalogService(CatalogRepository catalog) { this.catalog = catalog; }

    @Transactional(readOnly = true)
    public List<Category> categories() { return catalog.categories(); }
    @Transactional(readOnly = true)
    public List<Brand> brands() { return catalog.brands(); }
    @Transactional(readOnly = true)
    public List<Attribute> attributes(long categoryId) { category(categoryId); return catalog.attributes(categoryId); }
    @Transactional(readOnly = true)
    public ProductPage products(String query, long categoryId, long brandId, String status, int page, int size) {
        if (query.length() > 150 || categoryId < 0 || brandId < 0 || page < 0 || size < 1 || size > 100
                || !Set.of("", "ACTIVE", "OUT_OF_STOCK", "INACTIVE").contains(status)) invalid("Bộ lọc hoặc phân trang không hợp lệ");
        return catalog.products(query.strip(), categoryId, brandId, status, page, size);
    }
    @Transactional(readOnly = true)
    public ProductDetail detail(long id) {
        return new ProductDetail(product(id), catalog.variants(id), catalog.images(id), catalog.specifications(id));
    }

    public Category saveCategory(Long id, CategoryInput input) {
        catalog.lockCatalog();
        if (id != null) category(id);
        Set<Long> visited = new HashSet<>();
        if (id != null) visited.add(id);
        Long parent = input.parentId();
        while (parent != null) {
            if (!visited.add(parent)) invalid("Danh mục cha tạo thành vòng lặp");
            parent = category(parent).parentId();
        }
        return catalog.saveCategory(id, input);
    }
    public void hideCategory(long id) { catalog.lockCatalog(); category(id); catalog.hideCategory(id); }
    public Brand saveBrand(Long id, BrandInput input) {
        catalog.lockCatalog();
        if (id != null) brand(id);
        return catalog.saveBrand(id, input);
    }
    public void hideBrand(long id) { catalog.lockCatalog(); brand(id); catalog.hideBrand(id); }
    public Attribute saveAttribute(long categoryId, Long id, AttributeInput input) {
        catalog.lockCatalog(); category(categoryId);
        if (id != null) {
            Attribute old = attributeInCategory(categoryId, id);
            if (!old.dataType().equals(input.dataType()) && catalog.attributeUsed(id)) {
                conflict("Không thể đổi kiểu thông số đã có dữ liệu sản phẩm");
            }
        }
        return catalog.saveAttribute(categoryId, id, input);
    }
    public void deleteAttribute(long categoryId, long id) {
        catalog.lockCatalog(); attributeInCategory(categoryId, id);
        if (catalog.attributeUsed(id)) conflict("Thông số đang được sản phẩm sử dụng");
        catalog.deleteAttribute(id);
    }
    public Product saveProduct(Long id, ProductInput input) {
        catalog.lockCatalog();
        Category category = category(input.categoryId());
        Brand brand = brand(input.brandId());
        if (!input.status().equals("INACTIVE") && (!category.active() || !brand.active())) {
            invalid("Chọn danh mục và thương hiệu đang hoạt động trước khi hiển thị sản phẩm");
        }
        if (id != null) {
            Product old = product(id);
            if (old.categoryId() != input.categoryId() && !catalog.specifications(id).isEmpty()) {
                conflict("Xóa thông số hiện tại trước khi chuyển sang danh mục khác");
            }
        }
        return catalog.saveProduct(id, input);
    }
    // Always soft-delete, including records without orders: preserve references, SKU and inventory history.
    public void hideProduct(long id) { catalog.lockCatalog(); product(id); catalog.hideProduct(id); }
    public Variant saveVariant(long productId, Long id, VariantInput input) {
        catalog.lockCatalog(); product(productId);
        if (id != null) variantInProduct(productId, id);
        if (input.salePrice().compareTo(input.listPrice()) > 0) invalid("Giá bán không được vượt giá niêm yết");
        if (catalog.skuExists(input.sku(), id)) throw new BusinessException(ErrorCode.CATALOG_DUPLICATE_SKU);
        return catalog.saveVariant(productId, id, input);
    }
    public void hideVariant(long productId, long id) {
        catalog.lockCatalog(); product(productId); variantInProduct(productId, id); catalog.hideVariant(id);
    }
    public List<Image> images(long productId, ImagesInput input) {
        catalog.lockCatalog(); product(productId);
        if (!input.items().isEmpty() && input.items().stream().filter(ImageInput::primaryImage).count() != 1) {
            invalid("Danh sách ảnh phải có đúng một ảnh đại diện");
        }
        for (ImageInput image : input.items()) if (image.variantId() != null) variantInProduct(productId, image.variantId());
        catalog.clearImages(productId);
        input.items().forEach(image -> catalog.addImage(productId, image));
        return catalog.images(productId);
    }
    public List<Specification> specifications(long productId, SpecificationsInput input) {
        catalog.lockCatalog();
        Product product = product(productId);
        List<BigDecimal> numbers = new ArrayList<>();
        Set<String> unique = new HashSet<>();
        for (SpecificationInput spec : input.items()) {
            if (spec.variantId() != null) variantInProduct(productId, spec.variantId());
            Attribute attribute = attributeInCategory(product.categoryId(), spec.specAttributeId());
            if (!unique.add(spec.variantId() + ":" + spec.specAttributeId())) invalid("Thông số bị lặp trong cùng sản phẩm hoặc SKU");
            numbers.add(number(attribute, spec.valueText()));
        }
        // Validate the complete replacement before deleting anything; transaction covers the entire write.
        catalog.clearSpecifications(productId);
        for (int i = 0; i < input.items().size(); i++) {
            SpecificationInput value = input.items().get(i);
            catalog.addSpecification(productId, new SpecificationInput(value.variantId(), value.specAttributeId(), value.valueText().strip()), numbers.get(i));
        }
        return catalog.specifications(productId);
    }
    private BigDecimal number(Attribute attribute, String value) {
        if (attribute.dataType().equals("BOOLEAN") && !Set.of("true", "false").contains(value.strip())) {
            invalid("Thông số BOOLEAN chỉ nhận true hoặc false");
        }
        if (!attribute.dataType().equals("NUMBER")) return null;
        try {
            BigDecimal number = new BigDecimal(value.strip());
            BigDecimal normalized = number.stripTrailingZeros();
            if (Math.max(0, normalized.scale()) > 4 || (long) normalized.precision() - normalized.scale() > 14) {
                invalid("Thông số NUMBER tối đa 14 chữ số phần nguyên và 4 chữ số thập phân");
            }
            return normalized;
        } catch (NumberFormatException | ArithmeticException exception) {
            invalid("Thông số NUMBER phải là số hợp lệ");
            return null;
        }
    }
    private Category category(long id) { return catalog.category(id).orElseThrow(CatalogService::notFound); }
    private Brand brand(long id) { return catalog.brand(id).orElseThrow(CatalogService::notFound); }
    private Product product(long id) { return catalog.product(id).orElseThrow(CatalogService::notFound); }
    private Attribute attributeInCategory(long categoryId, long id) {
        Attribute attribute = catalog.attribute(id).orElseThrow(CatalogService::notFound);
        if (attribute.categoryId() != categoryId) invalid("Thông số không thuộc danh mục sản phẩm");
        return attribute;
    }
    private void variantInProduct(long productId, long id) {
        Variant variant = catalog.variant(id).orElseThrow(CatalogService::notFound);
        if (variant.productId() != productId) invalid("SKU không thuộc sản phẩm này");
    }
    private static BusinessException notFound() { return new BusinessException(ErrorCode.CATALOG_NOT_FOUND); }
    private static void invalid(String message) { throw new BusinessException(ErrorCode.VALIDATION_ERROR, message, null); }
    private static void conflict(String message) { throw new BusinessException(ErrorCode.CATALOG_IN_USE, message, null); }
}
