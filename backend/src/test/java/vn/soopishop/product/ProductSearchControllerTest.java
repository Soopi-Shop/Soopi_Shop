package vn.soopishop.product;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.GlobalExceptionHandler;
import vn.soopishop.common.PageMeta;
import vn.soopishop.common.TraceIdFilter;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.security.ClerkJwtAuthenticationConverter;
import vn.soopishop.security.SecurityErrorHandler;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.verify.DatabaseVerifier;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static vn.soopishop.product.ProductSearchDtos.*;

@WebMvcTest(ProductSearchController.class)
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, TraceIdFilter.class})
class ProductSearchControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean ProductSearchService service;
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean DatabaseVerifier verifier;

    private static ProductSummary product() {
        return new ProductSummary(1, "CPU AMD Ryzen 7 7800X3D", "cpu-amd-ryzen-7-7800x3d", 1, "CPU", 2, "AMD",
                "NEW_FULLBOX", "ACTIVE", new BigDecimal("9890000"), new BigDecimal("10990000"), null,
                new BigDecimal("4.90"), 12, true, OffsetDateTime.parse("2026-11-21T09:16:00Z"), 5L);
    }

    @Test void guestSearchReturnsItemsWithRootLevelPageMeta() throws Exception {
        when(service.search(any())).thenReturn(new ProductSearchService.SearchResult(
                new ProductList(List.of(product())), PageMeta.of(0, 20, 45, "salePrice,asc")));

        mvc.perform(get("/api/v1/products").param("keyword", "7800X3D").param("sort", "salePrice,asc")
                        .param("specs[socket]", "AM5").param("categoryId", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.items[0].slug").value("cpu-amd-ryzen-7-7800x3d"))
                .andExpect(jsonPath("$.data.items[0].minSalePrice").value(9890000))
                .andExpect(jsonPath("$.data.items[0].inStock").value(true))
                .andExpect(jsonPath("$.data.items[0].soldCount").value(5))
                .andExpect(jsonPath("$.meta.page").value(0))
                .andExpect(jsonPath("$.meta.size").value(20))
                .andExpect(jsonPath("$.meta.totalElements").value(45))
                .andExpect(jsonPath("$.meta.totalPages").value(3))
                .andExpect(jsonPath("$.meta.sort").value("salePrice,asc"))
                .andExpect(jsonPath("$.traceId").isNotEmpty());

        verify(service).search(argThat(c -> c.keyword().equals("7800X3D") && c.categoryId() == 1L
                && c.specs().get("socket").equals(List.of("AM5")) && c.sort() == ProductSearchCriteria.Sort.PRICE_ASC));
        verifyNoInteractions(decoder);
    }

    @Test void malformedQueryIsValidationErrorWithField() throws Exception {
        mvc.perform(get("/api/v1/products").param("size", "500"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.error.metadata.field").value("size"));
        verifyNoInteractions(service);
    }

    @Test void lookupEndpointsArePublic() throws Exception {
        when(service.categories()).thenReturn(List.of(new CategoryItem(1, null, "CPU", "cpu", null)));
        when(service.brands(1L)).thenReturn(List.of(new BrandItem(2, "AMD", "amd", null, 3)));
        when(service.specAttributes(1)).thenReturn(List.of(new SpecAttributeItem(5, "socket", "Socket", null,
                "TEXT", 1, null, null, List.of(new SpecOption("AM5", "AM5", 3)))));

        mvc.perform(get("/api/v1/categories")).andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].slug").value("cpu"));
        mvc.perform(get("/api/v1/brands").param("categoryId", "1")).andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].productCount").value(3));
        mvc.perform(get("/api/v1/categories/1/spec-attributes")).andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].options[0].value").value("AM5"));
        mvc.perform(get("/api/v1/brands").param("categoryId", "abc")).andExpect(status().isBadRequest());
    }

    @Test void writesStayProtected() throws Exception {
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/products"))
                .andExpect(status().isUnauthorized());
    }

    @Test void brokenTokenOnPublicEndpointIsRejected() throws Exception {
        // A stale token must surface as 401 so the client can refresh it, rather than silently acting as guest.
        when(decoder.decode("expired")).thenThrow(new BadJwtException("expired"));
        mvc.perform(get("/api/v1/products").header("Authorization", "Bearer expired"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(service);
    }

    @Test void guestDetailReturnsProductVariantsImagesAndSpecs() throws Exception {
        var detail = new ProductDetailItem(
                1L, "CPU AMD Ryzen 7 7800X3D", "cpu-amd-ryzen-7-7800x3d", "Mô tả CPU", 36,
                "NEW_FULLBOX", "ACTIVE", new BigDecimal("4.90"), 12, 1L, "CPU", 2L, "AMD",
                List.of(new VariantItem(10L, "AMD-7800X3D-BOX", "Box chính hãng",
                        new BigDecimal("10990000"), new BigDecimal("9890000"), 5, 2, true)),
                List.of(new ImageItem(100L, null, "https://img.example/7800x3d.png", true, 0)),
                List.of(new SpecificationItem(200L, null, 5L, "Socket", "socket", null, "AM5", null))
        );
        when(service.getProductDetail("cpu-amd-ryzen-7-7800x3d")).thenReturn(detail);

        mvc.perform(get("/api/v1/products/cpu-amd-ryzen-7-7800x3d"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.slug").value("cpu-amd-ryzen-7-7800x3d"))
                .andExpect(jsonPath("$.data.variants[0].sku").value("AMD-7800X3D-BOX"))
                .andExpect(jsonPath("$.data.variants[0].stockQuantity").value(5))
                .andExpect(jsonPath("$.data.images[0].primaryImage").value(true))
                .andExpect(jsonPath("$.data.specifications[0].attributeCode").value("socket"));
        verifyNoInteractions(decoder);
    }

    @Test void missingProductDetailReturnsCatalogNotFound() throws Exception {
        when(service.getProductDetail("khong-ton-tai")).thenThrow(new BusinessException(ErrorCode.CATALOG_NOT_FOUND));

        mvc.perform(get("/api/v1/products/khong-ton-tai"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("CATALOG_NOT_FOUND"));
    }

    @Test void guestReviewsReturnPaginatedList() throws Exception {
        var review = new ReviewItem(1L, "Nguyễn Văn A", 5, "Hiệu năng rất tốt", true,
                OffsetDateTime.parse("2026-11-22T10:00:00Z"));
        when(service.getProductReviews("cpu-amd-ryzen-7-7800x3d", 0, 5))
                .thenReturn(new ProductSearchService.ReviewResult(new ReviewList(List.of(review)),
                        PageMeta.of(0, 5, 1, "createdAt,desc")));

        mvc.perform(get("/api/v1/products/cpu-amd-ryzen-7-7800x3d/reviews").param("page", "0").param("size", "5"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.items[0].reviewerName").value("Nguyễn Văn A"))
                .andExpect(jsonPath("$.data.items[0].verifiedPurchase").value(true))
                .andExpect(jsonPath("$.meta.totalElements").value(1));
        verifyNoInteractions(decoder);
    }

    @Test void invalidReviewsPaginationReturnsValidationError() throws Exception {
        when(service.getProductReviews("cpu-amd-ryzen-7-7800x3d", -1, 10))
                .thenThrow(new BusinessException(ErrorCode.VALIDATION_ERROR, "Số trang phải >= 0",
                        java.util.Map.of("field", "page")));

        mvc.perform(get("/api/v1/products/cpu-amd-ryzen-7-7800x3d/reviews").param("page", "-1"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.error.metadata.field").value("page"));
    }

    @Test void guestCompareReturnsProductsAndUnifiedAttributes() throws Exception {
        var compareResult = new CompareResult(
                1L, "CPU",
                List.of(
                        new CompareProductItem(1L, "Ryzen 7 7800X3D", "ryzen-7-7800x3d", 2L, "AMD", "NEW_FULLBOX", 36,
                                new BigDecimal("4.90"), 12, null, true,
                                List.of(new VariantItem(10L, "AMD-7800X3D", "Box", new BigDecimal("10990000"),
                                        new BigDecimal("9890000"), 5, 2, true)),
                                List.of(new SpecificationItem(0L, null, 5L, "Socket", "socket", null, "AM5", null))),
                        new CompareProductItem(2L, "Core i7-14700K", "core-i7-14700k", 3L, "Intel", "NEW_FULLBOX", 36,
                                new BigDecimal("4.80"), 8, null, true,
                                List.of(new VariantItem(20L, "INTEL-14700K", "Box", new BigDecimal("11200000"),
                                        new BigDecimal("10490000"), 3, 2, true)),
                                List.of(new SpecificationItem(0L, null, 5L, "Socket", "socket", null, "LGA1700", null)))
                ),
                List.of(new CompareAttributeRow(5L, "socket", "Socket", null, 1))
        );
        when(service.compareProducts(List.of("1", "2"), null)).thenReturn(compareResult);

        mvc.perform(get("/api/v1/products/compare").param("ids", "1,2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.categoryName").value("CPU"))
                .andExpect(jsonPath("$.data.products.length()").value(2))
                .andExpect(jsonPath("$.data.attributes[0].code").value("socket"));
        verifyNoInteractions(decoder);
    }

    @Test void compareDifferentCategoryReturnsUnprocessableEntity() throws Exception {
        when(service.compareProducts(List.of("1", "3"), null))
                .thenThrow(new BusinessException(ErrorCode.CAT_COMPARE_DIFFERENT_CATEGORY,
                        "Chỉ có thể so sánh các sản phẩm cùng danh mục", java.util.Map.of("field", "ids")));

        mvc.perform(get("/api/v1/products/compare").param("ids", "1,3"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("CAT_COMPARE_DIFFERENT_CATEGORY"))
                .andExpect(jsonPath("$.error.metadata.field").value("ids"));
    }

    @Test void compareWithoutIdsReturnsInvalidCount() throws Exception {
        when(service.compareProducts(null, null))
                .thenThrow(new BusinessException(ErrorCode.CAT_COMPARE_INVALID_COUNT,
                        "Vui lòng chọn từ 2 đến 4 sản phẩm để so sánh", java.util.Map.of("field", "ids")));

        mvc.perform(get("/api/v1/products/compare"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("CAT_COMPARE_INVALID_COUNT"))
                .andExpect(jsonPath("$.error.metadata.field").value("ids"));
    }

    @Test void compareSlugProductDetailIsStillAccessible() throws Exception {
        var detail = new ProductDetailItem(
                42L, "Compare Product", "compare", "Mô tả", 12,
                "NEW_FULLBOX", "ACTIVE", new BigDecimal("5.00"), 1, 1L, "CPU", 2L, "AMD",
                List.of(), List.of(), List.of());
        when(service.findProductDetail("compare")).thenReturn(java.util.Optional.of(detail));

        mvc.perform(get("/api/v1/products/compare"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.slug").value("compare"));
        verify(service, never()).compareProducts(any(), any());
    }
}
