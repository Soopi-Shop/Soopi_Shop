package vn.soopishop.product;

import org.springframework.util.MultiValueMap;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.math.BigDecimal;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Validated query of API-PROD-01 (GET /api/v1/products), parsed from the raw query string.
 *
 * <p>Supported parameters: {@code keyword}, {@code categoryId}, {@code brandIds} (comma separated or repeated),
 * {@code minPrice}, {@code maxPrice}, {@code inStock}, {@code specs[code]=value} (repeat the parameter to OR several
 * values; a value may itself contain commas), {@code page}, {@code size}, {@code sort}. Unknown parameters are
 * ignored; malformed values raise {@code VALIDATION_ERROR}.</p>
 */
public record ProductSearchCriteria(String keyword, Long categoryId, List<Long> brandIds,
                                    BigDecimal minPrice, BigDecimal maxPrice, boolean inStock,
                                    Map<String, List<String>> specs, int page, int size, Sort sort) {

    public static final int DEFAULT_SIZE = 20;
    public static final int MAX_SIZE = 100;
    static final int MAX_KEYWORD = 100;
    static final int MAX_BRANDS = 20;
    static final int MAX_SPECS = 10;
    static final int MAX_SPEC_VALUE = 200;
    private static final Pattern SPEC_KEY = Pattern.compile("specs\\[([a-z0-9_]{1,100})]");

    public enum Sort {
        FEATURED("soldCount,desc"),
        NEWEST("createdAt,desc"),
        PRICE_ASC("salePrice,asc"),
        PRICE_DESC("salePrice,desc"),
        RATING_DESC("avgRating,desc");

        private final String value;

        Sort(String value) { this.value = value; }

        public String value() { return value; }

        static Sort parse(String raw) {
            if (raw == null || raw.isBlank()) return NEWEST;
            String normalized = raw.replace(" ", "");
            for (Sort sort : values()) {
                if (sort.value.equalsIgnoreCase(normalized)) return sort;
            }
            throw invalid("sort", raw, "Chỉ hỗ trợ soldCount,desc | createdAt,desc | salePrice,asc | salePrice,desc | avgRating,desc");
        }
    }

    public static ProductSearchCriteria from(MultiValueMap<String, String> params) {
        String keyword = single(params, "keyword");
        keyword = keyword == null ? "" : keyword.strip();
        if (keyword.length() > MAX_KEYWORD) {
            throw invalid("keyword", keyword, "Từ khóa tối đa " + MAX_KEYWORD + " ký tự");
        }

        Long categoryId = positiveLong("categoryId", single(params, "categoryId"));
        List<Long> brandIds = brandIds(params.get("brandIds"));
        BigDecimal minPrice = price("minPrice", single(params, "minPrice"));
        BigDecimal maxPrice = price("maxPrice", single(params, "maxPrice"));
        if (minPrice != null && maxPrice != null && minPrice.compareTo(maxPrice) > 0) {
            throw invalid("minPrice", minPrice, "Giá tối thiểu không được lớn hơn giá tối đa");
        }
        boolean inStock = bool("inStock", single(params, "inStock"));
        Map<String, List<String>> specs = specs(params);
        if (!specs.isEmpty() && categoryId == null) {
            throw invalid("categoryId", null, "Cần chọn danh mục trước khi lọc theo thông số kỹ thuật");
        }

        Integer page = integer("page", single(params, "page"));
        Integer size = integer("size", single(params, "size"));
        int resolvedPage = page == null ? 0 : page;
        int resolvedSize = size == null ? DEFAULT_SIZE : size;
        if (resolvedPage < 0) throw invalid("page", resolvedPage, "Trang bắt đầu từ 0");
        if (resolvedSize < 1 || resolvedSize > MAX_SIZE) {
            throw invalid("size", resolvedSize, "Kích thước trang từ 1 đến " + MAX_SIZE);
        }
        return new ProductSearchCriteria(keyword, categoryId, brandIds, minPrice, maxPrice, inStock, specs,
                resolvedPage, resolvedSize, Sort.parse(single(params, "sort")));
    }

    public long offset() {
        return (long) page * size;
    }

    private static String single(MultiValueMap<String, String> params, String name) {
        List<String> values = params.get(name);
        if (values == null || values.isEmpty()) return null;
        if (values.size() > 1) throw invalid(name, values, "Tham số chỉ được truyền một lần");
        String value = values.get(0);
        return value == null || value.isBlank() ? null : value.strip();
    }

    private static Long positiveLong(String field, String raw) {
        if (raw == null) return null;
        try {
            long value = Long.parseLong(raw);
            if (value > 0) return value;
        } catch (NumberFormatException ignored) {
            // reported below
        }
        throw invalid(field, raw, "Phải là số nguyên dương");
    }

    private static Integer integer(String field, String raw) {
        if (raw == null) return null;
        try {
            return Integer.parseInt(raw);
        } catch (NumberFormatException e) {
            throw invalid(field, raw, "Phải là số nguyên");
        }
    }

    private static BigDecimal price(String field, String raw) {
        BigDecimal value = decimal(field, raw);
        if (value != null && value.signum() < 0) throw invalid(field, raw, "Giá không được âm");
        return value;
    }

    static BigDecimal decimal(String field, String raw) {
        if (raw == null) return null;
        try {
            BigDecimal value = new BigDecimal(raw);
            // Guard against absurd exponents (e.g. 1e999999999) before they reach SQL.
            if (value.precision() - value.scale() > 18 || value.scale() > 4) throw new NumberFormatException();
            return value;
        } catch (NumberFormatException e) {
            throw invalid(field, raw, "Phải là số hợp lệ");
        }
    }

    private static boolean bool(String field, String raw) {
        if (raw == null) return false;
        if (raw.equalsIgnoreCase("true") || raw.equals("1")) return true;
        if (raw.equalsIgnoreCase("false") || raw.equals("0")) return false;
        throw invalid(field, raw, "Chỉ nhận true hoặc false");
    }

    private static List<Long> brandIds(List<String> raw) {
        if (raw == null) return List.of();
        LinkedHashSet<Long> ids = new LinkedHashSet<>();
        for (String chunk : raw) {
            if (chunk == null) continue;
            for (String part : chunk.split(",")) {
                if (part.isBlank()) continue;
                ids.add(positiveLong("brandIds", part.strip()));
            }
        }
        if (ids.size() > MAX_BRANDS) throw invalid("brandIds", ids.size(), "Tối đa " + MAX_BRANDS + " thương hiệu");
        return List.copyOf(ids);
    }

    /** Each occurrence of {@code specs[code]} is exactly one value, so values containing commas stay intact. */
    private static Map<String, List<String>> specs(MultiValueMap<String, String> params) {
        Map<String, List<String>> specs = new LinkedHashMap<>();
        for (Map.Entry<String, List<String>> entry : params.entrySet()) {
            if (!entry.getKey().startsWith("specs")) continue;
            Matcher matcher = SPEC_KEY.matcher(entry.getKey());
            if (!matcher.matches()) throw invalid(entry.getKey(), null, "Tên thông số lọc không hợp lệ");
            LinkedHashSet<String> values = new LinkedHashSet<>();
            for (String value : entry.getValue()) {
                if (value == null || value.isBlank()) continue;
                if (value.strip().length() > MAX_SPEC_VALUE) {
                    throw invalid(entry.getKey(), null, "Giá trị lọc tối đa " + MAX_SPEC_VALUE + " ký tự");
                }
                values.add(value.strip());
            }
            if (values.isEmpty()) continue;
            if (values.size() > SpecFilter.MAX_VALUES) {
                throw invalid(entry.getKey(), values.size(), "Tối đa " + SpecFilter.MAX_VALUES + " giá trị cho mỗi thông số");
            }
            specs.put(matcher.group(1), List.copyOf(values));
        }
        if (specs.size() > MAX_SPECS) throw invalid("specs", specs.size(), "Tối đa " + MAX_SPECS + " thông số lọc");
        return Collections.unmodifiableMap(specs);
    }

    static BusinessException invalid(String field, Object rejected, String reason) {
        Map<String, Object> metadata = new LinkedHashMap<>();
        metadata.put("field", field);
        metadata.put("reason", reason);
        if (rejected != null) metadata.put("rejectedValue", String.valueOf(rejected));
        return new BusinessException(ErrorCode.VALIDATION_ERROR, reason, metadata);
    }
}
