package vn.soopishop.product;

import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;

import java.util.List;

import static vn.soopishop.product.ProductSearchDtos.*;

/**
 * Public catalog discovery (BF-02, N1-32). GET access for Guest is granted in {@code SecurityConfig}.
 *
 * <ul>
 *   <li>API-CAT-01 {@code GET /api/v1/categories}</li>
 *   <li>API-CAT-02 {@code GET /api/v1/categories/{categoryId}/spec-attributes}</li>
 *   <li>API-CAT-03 {@code GET /api/v1/brands?categoryId=}</li>
 *   <li>API-PROD-01 {@code GET /api/v1/products}</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1")
public class ProductSearchController {

    private final ProductSearchService service;

    public ProductSearchController(ProductSearchService service) {
        this.service = service;
    }

    @GetMapping("/products")
    public ApiResponse<ProductList> search(@RequestParam MultiValueMap<String, String> params) {
        ProductSearchService.SearchResult result = service.search(ProductSearchCriteria.from(params));
        return ApiResponse.ok("Lấy danh sách sản phẩm thành công", result.data(), result.meta());
    }

    @GetMapping("/products/compare")
    public ApiResponse<?> compare(
            @RequestParam(required = false) List<String> ids,
            @RequestParam(required = false) List<String> productIds,
            @RequestParam MultiValueMap<String, String> allParams) {
        if (allParams.containsKey("ids") || allParams.containsKey("productIds")) {
            return ApiResponse.ok("So sánh sản phẩm thành công", service.compareProducts(ids, productIds));
        }
        var detail = service.findProductDetail("compare");
        if (detail.isPresent()) {
            return ApiResponse.ok("Lấy chi tiết sản phẩm thành công", detail.get());
        }
        return ApiResponse.ok("So sánh sản phẩm thành công", service.compareProducts(ids, productIds));
    }

    @GetMapping("/products/{idOrSlug}")
    public ApiResponse<ProductDetailItem> detail(@PathVariable String idOrSlug) {
        return ApiResponse.ok("Lấy chi tiết sản phẩm thành công", service.getProductDetail(idOrSlug));
    }

    @GetMapping("/products/{idOrSlug}/reviews")
    public ApiResponse<ReviewList> reviews(
            @PathVariable String idOrSlug,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size) {
        ProductSearchService.ReviewResult result = service.getProductReviews(idOrSlug, page, size);
        return ApiResponse.ok("Lấy đánh giá sản phẩm thành công", result.data(), result.meta());
    }

    @GetMapping("/categories")
    public ApiResponse<List<CategoryItem>> categories() {
        return ApiResponse.ok("Lấy danh mục thành công", service.categories());
    }

    @GetMapping("/categories/{categoryId}/spec-attributes")
    public ApiResponse<List<SpecAttributeItem>> specAttributes(@PathVariable long categoryId) {
        return ApiResponse.ok("Lấy thông số lọc thành công", service.specAttributes(categoryId));
    }

    @GetMapping("/brands")
    public ApiResponse<List<BrandItem>> brands(@RequestParam(required = false) Long categoryId) {
        return ApiResponse.ok("Lấy thương hiệu thành công", service.brands(categoryId));
    }
}
