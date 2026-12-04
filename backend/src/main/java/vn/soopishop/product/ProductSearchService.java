package vn.soopishop.product;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.common.PageMeta;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

import static vn.soopishop.product.ProductSearchDtos.*;
import static vn.soopishop.product.ProductSearchRepository.*;

@Service
public class ProductSearchService {

    /** Facet lists are for checkboxes; beyond this the UI should use a range instead. */
    static final int MAX_OPTIONS = 50;

    public record SearchResult(ProductList data, PageMeta meta) {}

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

    /** API-CAT-02: filterable attributes of a category with the values currently in stock of the catalog. */
    @Transactional(readOnly = true)
    public List<SpecAttributeItem> specAttributes(long categoryId) {
        List<AttributeRow> attributes = repository.attributes(categoryId).stream()
                .filter(AttributeRow::filterable).toList();
        Map<Long, List<FacetRow>> facets = repository.facetValues(attributes.stream().map(AttributeRow::id).toList())
                .stream().collect(Collectors.groupingBy(FacetRow::attributeId, LinkedHashMap::new, Collectors.toList()));
        List<SpecAttributeItem> items = new ArrayList<>();
        for (AttributeRow attribute : attributes) {
            List<FacetRow> rows = facets.getOrDefault(attribute.id(), List.of());
            boolean numeric = "NUMBER".equals(attribute.dataType());
            List<SpecOption> options = numeric ? numberOptions(rows) : textOptions(rows);
            BigDecimal min = numeric ? rows.stream().map(FacetRow::valueNumber).filter(v -> v != null)
                    .min(BigDecimal::compareTo).orElse(null) : null;
            BigDecimal max = numeric ? rows.stream().map(FacetRow::valueNumber).filter(v -> v != null)
                    .max(BigDecimal::compareTo).orElse(null) : null;
            items.add(new SpecAttributeItem(attribute.id(), attribute.code(), attribute.name(), attribute.unit(),
                    attribute.dataType(), attribute.displayOrder(), min, max,
                    options.size() > MAX_OPTIONS ? options.subList(0, MAX_OPTIONS) : options));
        }
        return items;
    }

    private List<SpecFilter> resolveSpecs(ProductSearchCriteria criteria) {
        if (criteria.specs().isEmpty()) return List.of();
        Map<String, AttributeRow> byCode = repository.attributes(criteria.categoryId()).stream()
                .filter(AttributeRow::filterable)
                .collect(Collectors.toMap(AttributeRow::code, Function.identity()));
        List<SpecFilter> filters = new ArrayList<>();
        criteria.specs().forEach((code, raw) -> {
            AttributeRow attribute = byCode.get(code);
            if (attribute == null) {
                throw ProductSearchCriteria.invalid("specs[" + code + "]", raw,
                        "Thông số không tồn tại hoặc không hỗ trợ lọc trong danh mục này");
            }
            filters.add(SpecFilter.parse(attribute.id(), code, attribute.dataType(), raw));
        });
        return filters;
    }

    /** One option per distinct number; the label keeps the first stored text (e.g. "16 GB"). */
    private static List<SpecOption> numberOptions(List<FacetRow> rows) {
        Map<BigDecimal, SpecOption> merged = new LinkedHashMap<>();
        for (FacetRow row : rows) {
            if (row.valueNumber() == null) continue;
            BigDecimal key = row.valueNumber().stripTrailingZeros();
            merged.merge(key, new SpecOption(key.toPlainString(), row.valueText(), row.productCount()),
                    (a, b) -> new SpecOption(a.value(), a.label(), a.productCount() + b.productCount()));
        }
        return List.copyOf(merged.values());
    }

    /** Values differing only by case are one option, matching the case-insensitive filter. */
    private static List<SpecOption> textOptions(List<FacetRow> rows) {
        Map<String, SpecOption> merged = new LinkedHashMap<>();
        for (FacetRow row : rows) {
            if (row.valueText() == null || row.valueText().isBlank()) continue;
            merged.merge(row.valueText().toLowerCase(java.util.Locale.ROOT),
                    new SpecOption(row.valueText(), row.valueText(), row.productCount()),
                    (a, b) -> new SpecOption(a.value(), a.label(), a.productCount() + b.productCount()));
        }
        return merged.values().stream()
                .sorted((a, b) -> a.label().compareToIgnoreCase(b.label())).toList();
    }
}
