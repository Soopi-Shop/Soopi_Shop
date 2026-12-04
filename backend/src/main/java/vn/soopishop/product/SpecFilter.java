package vn.soopishop.product;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * A resolved {@code specs[code]=value} filter. Several comma-separated values are OR-ed together;
 * different spec codes are AND-ed by the repository.
 *
 * <ul>
 *   <li>NUMBER attributes compare {@code product_specifications.value_number}: {@code 16}, {@code 8..16},
 *       {@code 8..} or {@code ..16}.</li>
 *   <li>TEXT / BOOLEAN attributes compare the trimmed {@code value_text}, ignoring case.</li>
 * </ul>
 */
public record SpecFilter(long attributeId, String code, boolean numeric, List<String> texts, List<Range> ranges) {

    static final int MAX_VALUES = 10;

    public record Range(BigDecimal min, BigDecimal max) {}

    public static SpecFilter parse(long attributeId, String code, String dataType, String raw) {
        String field = "specs[" + code + "]";
        List<String> parts = new ArrayList<>();
        for (String part : raw.split(",")) {
            if (!part.isBlank()) parts.add(part.strip());
        }
        if (parts.isEmpty()) throw ProductSearchCriteria.invalid(field, raw, "Giá trị lọc không được để trống");
        if (parts.size() > MAX_VALUES) {
            throw ProductSearchCriteria.invalid(field, raw, "Tối đa " + MAX_VALUES + " giá trị cho mỗi thông số");
        }
        if (!"NUMBER".equals(dataType)) {
            List<String> texts = parts.stream().map(p -> p.toLowerCase(Locale.ROOT)).distinct().toList();
            return new SpecFilter(attributeId, code, false, texts, List.of());
        }
        List<Range> ranges = new ArrayList<>();
        for (String part : parts) {
            ranges.add(range(field, part));
        }
        return new SpecFilter(attributeId, code, true, List.of(), List.copyOf(ranges));
    }

    private static Range range(String field, String part) {
        int separator = part.indexOf("..");
        if (separator < 0) {
            BigDecimal exact = ProductSearchCriteria.decimal(field, part);
            return new Range(exact, exact);
        }
        String lower = part.substring(0, separator).strip();
        String upper = part.substring(separator + 2).strip();
        BigDecimal min = lower.isEmpty() ? null : ProductSearchCriteria.decimal(field, lower);
        BigDecimal max = upper.isEmpty() ? null : ProductSearchCriteria.decimal(field, upper);
        if (min == null && max == null) throw ProductSearchCriteria.invalid(field, part, "Khoảng giá trị không hợp lệ");
        if (min != null && max != null && min.compareTo(max) > 0) {
            throw ProductSearchCriteria.invalid(field, part, "Giá trị đầu không được lớn hơn giá trị cuối");
        }
        return new Range(min, max);
    }
}
