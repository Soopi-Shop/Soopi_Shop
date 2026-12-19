package vn.soopishop.product;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.PageMeta;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;

import static vn.soopishop.product.ProductSearchDtos.*;
import static vn.soopishop.product.ProductSearchRepository.*;

@Service
public class ProductSearchService {

    /** Facet lists are for checkboxes; beyond this the UI should use a range instead. */
    static final int MAX_OPTIONS = 50;

    public record SearchResult(ProductList data, PageMeta meta) {}
    public record ReviewResult(ReviewList data, PageMeta meta) {}

    private final ProductSearchRepository repository;

    public ProductSearchService(ProductSearchRepository repository) {
        this.repository = repository;
    }

    @Transactional(readOnly = true)
    public SearchResult search(ProductSearchCriteria criteria) {
        List<SpecFilter> specs = resolveSpecs(criteria);
        SearchPage page = repository.search(criteria, specs);
        return new SearchResult(new ProductList(page.items()),
                PageMeta.of(criteria.page(), criteria.size(), page.totalElements(), criteria.sort().value()));
    }

    @Transactional(readOnly = true)
    public List<CategoryItem> categories() {
        return repository.activeCategories();
    }

    @Transactional(readOnly = true)
    public List<BrandItem> brands(Long categoryId) {
        return repository.activeBrands(categoryId);
    }

    /**
     * API-CAT-02: filterable attributes of a category with the values present in the catalog. A parent category lists
     * its sub-categories' products, so attributes of active sub-categories are included and merged by code.
     */
    @Transactional(readOnly = true)
    public List<SpecAttributeItem> specAttributes(long categoryId) {
        List<AttributeGroup> groups = attributeGroups(categoryId);
        Map<Long, Long> numberGroups = new LinkedHashMap<>();
        Map<Long, Long> textGroups = new LinkedHashMap<>();
        for (AttributeGroup group : groups) {
            Map<Long, Long> target = group.numeric() ? numberGroups : textGroups;
            group.attributeIds().forEach(id -> target.put(id, group.attribute().id()));
        }
        Map<Long, List<FacetRow>> facets = repository.facetValues(numberGroups, textGroups).stream()
                .collect(Collectors.groupingBy(FacetRow::attributeId, LinkedHashMap::new, Collectors.toList()));
        List<SpecAttributeItem> items = new ArrayList<>();
        for (AttributeGroup group : groups) {
            AttributeRow attribute = group.attribute();
            List<FacetRow> rows = facets.getOrDefault(attribute.id(), List.of());
            List<SpecOption> options = group.numeric() ? numberOptions(rows) : textOptions(rows);
            BigDecimal min = group.numeric() && !rows.isEmpty() ? rows.get(0).valueNumber() : null;
            BigDecimal max = group.numeric() && !rows.isEmpty() ? rows.get(rows.size() - 1).valueNumber() : null;
            items.add(new SpecAttributeItem(attribute.id(), attribute.code(), attribute.name(), attribute.unit(),
                    attribute.dataType(), attribute.displayOrder(), min, max,
                    options.size() > MAX_OPTIONS ? options.subList(0, MAX_OPTIONS) : options));
        }
        return items;
    }

    private List<SpecFilter> resolveSpecs(ProductSearchCriteria criteria) {
        if (criteria.specs().isEmpty()) return List.of();
        Map<String, AttributeGroup> byCode = attributeGroups(criteria.categoryId()).stream()
                .collect(Collectors.toMap(g -> g.attribute().code(), Function.identity()));
        List<SpecFilter> filters = new ArrayList<>();
        criteria.specs().forEach((code, raw) -> {
            AttributeGroup group = byCode.get(code);
            if (group == null) {
                throw ProductSearchCriteria.invalid("specs[" + code + "]", raw,
                        "Thông số không tồn tại hoặc không hỗ trợ lọc trong danh mục này");
            }
            filters.add(SpecFilter.parse(group.attributeIds(), code, group.attribute().dataType(), raw));
        });
        return filters;
    }

    /**
     * Filterable attributes of the category tree grouped by code. The nearest declaration (the category itself, then
     * the closest sub-category) defines the group; same-code attributes elsewhere in the tree join it only when their
     * data type and unit match, so values are always compared like for like.
     */
    record AttributeGroup(AttributeRow attribute, List<Long> attributeIds) {
        boolean numeric() {
            return "NUMBER".equals(attribute.dataType());
        }
    }

    private List<AttributeGroup> attributeGroups(long categoryId) {
        Map<String, AttributeRow> canonical = new LinkedHashMap<>();
        Map<String, List<Long>> ids = new LinkedHashMap<>();
        for (AttributeRow row : repository.attributes(categoryId)) {
            if (!row.filterable()) continue;
            AttributeRow first = canonical.putIfAbsent(row.code(), row);
            if (first == null) {
                ids.put(row.code(), new ArrayList<>(List.of(row.id())));
            } else if (first.dataType().equals(row.dataType()) && Objects.equals(first.unit(), row.unit())) {
                ids.get(row.code()).add(row.id());
            }
        }
        List<AttributeGroup> groups = new ArrayList<>();
        canonical.forEach((code, row) -> groups.add(new AttributeGroup(row, List.copyOf(ids.get(code)))));
        groups.sort(Comparator.comparingInt((AttributeGroup g) -> g.attribute().displayOrder())
                .thenComparingLong(g -> g.attribute().id()));
        return groups;
    }

    /** Rows arrive already merged and counted per distinct number; the label keeps a stored text (e.g. "16 GB"). */
    private static List<SpecOption> numberOptions(List<FacetRow> rows) {
        return rows.stream().map(row -> new SpecOption(row.valueNumber().stripTrailingZeros().toPlainString(),
                row.valueText(), row.productCount())).toList();
    }

    /** Rows arrive already merged case-insensitively, matching the case-insensitive filter. */
    private static List<SpecOption> textOptions(List<FacetRow> rows) {
        return rows.stream().map(row -> new SpecOption(row.valueText(), row.valueText(), row.productCount()))
                .sorted((a, b) -> a.label().compareToIgnoreCase(b.label())).toList();
    }

    @Transactional(readOnly = true)
    public java.util.Optional<ProductDetailItem> findProductDetail(String idOrSlug) {
        return repository.findProductDetail(idOrSlug);
    }

    @Transactional(readOnly = true)
    public ProductDetailItem getProductDetail(String idOrSlug) {
        return repository.findProductDetail(idOrSlug)
                .orElseThrow(() -> new BusinessException(ErrorCode.CATALOG_NOT_FOUND));
    }

    @Transactional(readOnly = true)
    public ReviewResult getProductReviews(String idOrSlug, int page, int size) {
        if (page < 0) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Số trang phải >= 0", Map.of("field", "page"));
        }
        if (size < 1 || size > 50) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Kích thước trang phải từ 1 đến 50", Map.of("field", "size"));
        }
        long productId = repository.findProductIdByIdOrSlug(idOrSlug)
                .orElseThrow(() -> new BusinessException(ErrorCode.CATALOG_NOT_FOUND));
        ReviewPage reviews = repository.findProductReviews(productId, page, size);
        return new ReviewResult(new ReviewList(reviews.items()),
                PageMeta.of(page, size, reviews.totalElements(), "createdAt,desc"));
    }

    @Transactional(readOnly = true)
    public CompareResult compareProducts(List<String> ids, List<String> productIds) {
        if (ids != null && !ids.isEmpty() && productIds != null && !productIds.isEmpty()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "Chỉ được truyền một trong hai tham số ids hoặc productIds",
                    Map.of("field", "ids,productIds"));
        }
        String field = productIds != null && !productIds.isEmpty() ? "productIds" : "ids";
        List<String> raw = "productIds".equals(field) ? productIds : ids;
        if (raw == null || raw.isEmpty()) {
            throw new BusinessException(ErrorCode.CAT_COMPARE_INVALID_COUNT,
                    "Vui lòng chọn từ 2 đến 4 sản phẩm để so sánh", Map.of("field", field));
        }
        List<Long> parsed = new ArrayList<>(raw.size());
        LinkedHashSet<Long> distinct = new LinkedHashSet<>();
        for (String token : raw) {
            if (token == null || token.isBlank() || !token.trim().matches("\\d+")) {
                throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                        "Danh sách mã sản phẩm không hợp lệ", Map.of("field", field));
            }
            try {
                long id = Long.parseLong(token.trim());
                if (id <= 0) {
                    throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                            "Mã sản phẩm phải là số nguyên dương", Map.of("field", field));
                }
                parsed.add(id);
                distinct.add(id);
            } catch (NumberFormatException ex) {
                throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                        "Mã sản phẩm không hợp lệ", Map.of("field", field));
            }
        }
        if (distinct.size() > 4) {
            throw new BusinessException(ErrorCode.CAT_COMPARE_INVALID_COUNT,
                    "Chỉ được so sánh tối đa 4 sản phẩm", Map.of("field", field));
        }
        return compareByIds(List.copyOf(distinct), field);
    }

    @Transactional(readOnly = true)
    public CompareResult compareProducts(List<Long> ids) {
        return compareByIds(ids, "ids");
    }

    private CompareResult compareByIds(List<Long> ids, String field) {
        if (ids == null) {
            throw new BusinessException(ErrorCode.CAT_COMPARE_INVALID_COUNT,
                    "Vui lòng chọn từ 2 đến 4 sản phẩm để so sánh", Map.of("field", field));
        }
        if (ids.stream().anyMatch(id -> id == null || id <= 0)) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "Mã sản phẩm phải là số nguyên dương", Map.of("field", field));
        }
        List<Long> distinctIds = ids.stream().distinct().toList();
        if (distinctIds.size() > 4) {
            throw new BusinessException(ErrorCode.CAT_COMPARE_INVALID_COUNT,
                    "Chỉ được so sánh tối đa 4 sản phẩm", Map.of("field", field));
        }
        if (distinctIds.size() < 2) {
            throw new BusinessException(ErrorCode.CAT_COMPARE_INVALID_COUNT,
                    "Vui lòng chọn từ 2 đến 4 sản phẩm khác nhau để so sánh", Map.of("field", field));
        }

        CompareLookupResult lookup = repository.findProductsForComparison(distinctIds);
        if (lookup.status() == CompareLookupResult.Status.NOT_FOUND) {
            throw new BusinessException(ErrorCode.CATALOG_NOT_FOUND);
        }
        if (lookup.status() == CompareLookupResult.Status.DIFFERENT_CATEGORY) {
            throw new BusinessException(ErrorCode.CAT_COMPARE_DIFFERENT_CATEGORY,
                    "Chỉ có thể so sánh các sản phẩm cùng danh mục", Map.of("field", field));
        }
        if (lookup.status() == CompareLookupResult.Status.DIFFERENT_ACCESSORY_TYPE) {
            throw new BusinessException(ErrorCode.CAT_COMPARE_DIFFERENT_CATEGORY,
                    "Chỉ có thể so sánh các phụ kiện cùng loại phụ kiện", Map.of("field", field));
        }
        List<CompareProductRow> rows = lookup.rows();

        long categoryId = rows.get(0).categoryId();
        String categoryName = rows.get(0).categoryName();

        Map<Long, CompareAttributeRow> attributeMap = new LinkedHashMap<>();
        List<CompareProductItem> products = new ArrayList<>(rows.size());
        for (CompareProductRow row : rows) {
            boolean inStock = row.variants().stream().anyMatch(v -> v.stockQuantity() > 0);
            List<SpecificationItem> specs = new ArrayList<>(row.specifications().size());
            for (CompareSpecRow spec : row.specifications()) {
                attributeMap.putIfAbsent(spec.specAttributeId(), new CompareAttributeRow(
                        spec.specAttributeId(), spec.code(), spec.name(), spec.unit(), spec.displayOrder()));
                specs.add(new SpecificationItem(
                        spec.id(), spec.variantId(), spec.specAttributeId(), spec.name(), spec.code(),
                        spec.unit(), spec.valueText(), spec.valueNumber()));
            }
            products.add(new CompareProductItem(
                    row.id(), row.name(), row.slug(), row.brandId(), row.brandName(),
                    row.conditionType(), row.warrantyMonths(), row.avgRating(), row.reviewCount(),
                    row.primaryImageUrl(), inStock, row.variants(), specs));
        }

        List<CompareAttributeRow> attributes = attributeMap.values().stream()
                .sorted(Comparator.comparingInt(CompareAttributeRow::displayOrder)
                        .thenComparingLong(CompareAttributeRow::specAttributeId))
                .toList();

        return new CompareResult(categoryId, categoryName, products, attributes);
    }
}
