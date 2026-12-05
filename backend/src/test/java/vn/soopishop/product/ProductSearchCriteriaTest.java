package vn.soopishop.product;

import org.junit.jupiter.api.Test;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class ProductSearchCriteriaTest {

    private static MultiValueMap<String, String> query(String... pairs) {
        MultiValueMap<String, String> params = new LinkedMultiValueMap<>();
        for (int i = 0; i < pairs.length; i += 2) params.add(pairs[i], pairs[i + 1]);
        return params;
    }

    private static void rejects(String field, String... pairs) {
        BusinessException error = assertThrows(BusinessException.class, () -> ProductSearchCriteria.from(query(pairs)));
        assertEquals(ErrorCode.VALIDATION_ERROR, error.code());
        assertEquals(field, error.metadata().get("field"));
    }

    @Test void defaultsMatchApiContract() {
        ProductSearchCriteria criteria = ProductSearchCriteria.from(query());
        assertEquals("", criteria.keyword());
        assertNull(criteria.categoryId());
        assertEquals(List.of(), criteria.brandIds());
        assertFalse(criteria.inStock());
        assertEquals(0, criteria.page());
        assertEquals(20, criteria.size());
        assertEquals(ProductSearchCriteria.Sort.NEWEST, criteria.sort());
        assertEquals(Map.of(), criteria.specs());
    }

    @Test void parsesEveryFilter() {
        ProductSearchCriteria criteria = ProductSearchCriteria.from(query(
                "keyword", "  RTX 4070 ", "categoryId", "2", "brandIds", "3,1", "brandIds", "3",
                "minPrice", "1000000", "maxPrice", "25000000.50", "inStock", "true",
                "specs[vram]", "8..16", "specs[memory_type]", "GDDR6X", "page", "2", "size", "100",
                "sort", "salePrice,desc", "unknown", "ignored"));
        assertEquals("RTX 4070", criteria.keyword());
        assertEquals(2L, criteria.categoryId());
        assertEquals(List.of(3L, 1L), criteria.brandIds());
        assertEquals(new BigDecimal("1000000"), criteria.minPrice());
        assertEquals(new BigDecimal("25000000.50"), criteria.maxPrice());
        assertTrue(criteria.inStock());
        assertEquals(Map.of("vram", List.of("8..16"), "memory_type", List.of("GDDR6X")), criteria.specs());
        assertEquals(200, criteria.offset());
        assertEquals(ProductSearchCriteria.Sort.PRICE_DESC, criteria.sort());
    }

    @Test void blankValuesMeanNoFilter() {
        ProductSearchCriteria criteria = ProductSearchCriteria.from(query(
                "keyword", " ", "categoryId", "", "brandIds", "", "minPrice", "", "specs[socket]", ""));
        assertEquals("", criteria.keyword());
        assertNull(criteria.categoryId());
        assertEquals(List.of(), criteria.brandIds());
        assertNull(criteria.minPrice());
        assertEquals(Map.of(), criteria.specs());
    }

    @Test void rejectsMalformedValues() {
        rejects("page", "page", "-1");
        rejects("page", "page", "abc");
        rejects("size", "size", "0");
        rejects("size", "size", "101");
        rejects("categoryId", "categoryId", "0");
        rejects("brandIds", "brandIds", "1,x");
        rejects("minPrice", "minPrice", "-5");
        rejects("maxPrice", "maxPrice", "1e999999");
        rejects("minPrice", "minPrice", "10", "maxPrice", "5");
        rejects("inStock", "inStock", "yes");
        rejects("sort", "sort", "name,asc");
        rejects("keyword", "keyword", "a".repeat(101));
        rejects("page", "page", "1", "page", "2");
    }

    @Test void repeatedSpecParametersAreSeparateValuesAndCommasAreKept() {
        ProductSearchCriteria criteria = ProductSearchCriteria.from(query("categoryId", "1",
                "specs[ports]", " USB-C, HDMI ", "specs[ports]", "DisplayPort", "specs[ports]", "USB-C, HDMI"));
        assertEquals(Map.of("ports", List.of("USB-C, HDMI", "DisplayPort")), criteria.specs());
        String[] eleven = new String[24];
        eleven[0] = "categoryId";
        eleven[1] = "1";
        for (int i = 0; i < 11; i++) {
            eleven[2 + i * 2] = "specs[vram]";
            eleven[3 + i * 2] = String.valueOf(i);
        }
        rejects("specs[vram]", eleven);
        rejects("specs[ports]", "categoryId", "1", "specs[ports]", "x".repeat(201));
    }

    @Test void specsNeedCategoryAndValidKeys() {
        rejects("categoryId", "specs[socket]", "AM5");
        rejects("specs[Socket]", "categoryId", "1", "specs[Socket]", "AM5");
        rejects("specs.socket", "categoryId", "1", "specs.socket", "AM5");
    }

    @Test void sortAcceptsContractSpellings() {
        assertEquals(ProductSearchCriteria.Sort.PRICE_ASC, ProductSearchCriteria.from(query("sort", "salePrice, asc")).sort());
        assertEquals(ProductSearchCriteria.Sort.NEWEST, ProductSearchCriteria.from(query("sort", "createdAt,DESC")).sort());
    }

    @Test void specValuesParseByDataType() {
        SpecFilter text = SpecFilter.parse(List.of(7L), "socket", "TEXT", List.of(" AM5 ", "lga1700", "am5", "USB-C, HDMI"));
        assertFalse(text.numeric());
        assertEquals(List.of(7L), text.attributeIds());
        assertEquals(List.of("am5", "lga1700", "usb-c, hdmi"), text.texts());

        SpecFilter number = SpecFilter.parse(List.of(8L, 9L), "vram", "NUMBER", List.of("8..16", " 24", "..4", "32.."));
        assertTrue(number.numeric());
        assertEquals(List.of(8L, 9L), number.attributeIds());
        assertEquals(List.of(
                new SpecFilter.Range(new BigDecimal("8"), new BigDecimal("16")),
                new SpecFilter.Range(new BigDecimal("24"), new BigDecimal("24")),
                new SpecFilter.Range(null, new BigDecimal("4")),
                new SpecFilter.Range(new BigDecimal("32"), null)), number.ranges());

        assertThrows(BusinessException.class, () -> number("16..8"));
        assertThrows(BusinessException.class, () -> number(".."));
        assertThrows(BusinessException.class, () -> number("many"));
        // Commas are no longer a separator, so "8,16" is one malformed number.
        assertThrows(BusinessException.class, () -> number("8,16"));
    }

    private static SpecFilter number(String raw) {
        return SpecFilter.parse(List.of(8L), "vram", "NUMBER", List.of(raw));
    }

    @Test void likeWildcardsAreLiteral() {
        assertEquals("100\\%\\_a\\\\b", ProductSearchRepository.escapeLike("100%_a\\b"));
    }
}
