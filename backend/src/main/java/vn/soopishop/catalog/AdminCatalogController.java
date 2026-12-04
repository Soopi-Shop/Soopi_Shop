package vn.soopishop.catalog;

import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import vn.soopishop.common.ApiResponse;
import java.util.List;
import static vn.soopishop.catalog.CatalogDtos.*;

@RestController
@RequestMapping("/api/v1/admin")
@PreAuthorize("hasRole('ADMIN')")
public class AdminCatalogController {
    private final CatalogService catalog;
    public AdminCatalogController(CatalogService catalog) { this.catalog = catalog; }
    private <T> ApiResponse<T> ok(T data) { return ApiResponse.ok("Thao tác danh mục thành công", data); }

    @GetMapping("/categories") public ApiResponse<List<Category>> categories() { return ok(catalog.categories()); }
    @PostMapping("/categories") public ApiResponse<Category> createCategory(@Valid @RequestBody CategoryInput input) { return ok(catalog.saveCategory(null, input)); }
    @PutMapping("/categories/{id}") public ApiResponse<Category> updateCategory(@PathVariable long id, @Valid @RequestBody CategoryInput input) { return ok(catalog.saveCategory(id, input)); }
    @DeleteMapping("/categories/{id}") public ApiResponse<Void> hideCategory(@PathVariable long id) { catalog.hideCategory(id); return ok(null); }
    @GetMapping("/brands") public ApiResponse<List<Brand>> brands() { return ok(catalog.brands()); }
    @PostMapping("/brands") public ApiResponse<Brand> createBrand(@Valid @RequestBody BrandInput input) { return ok(catalog.saveBrand(null, input)); }
    @PutMapping("/brands/{id}") public ApiResponse<Brand> updateBrand(@PathVariable long id, @Valid @RequestBody BrandInput input) { return ok(catalog.saveBrand(id, input)); }
    @DeleteMapping("/brands/{id}") public ApiResponse<Void> hideBrand(@PathVariable long id) { catalog.hideBrand(id); return ok(null); }
    @GetMapping("/categories/{categoryId}/attributes") public ApiResponse<List<Attribute>> attributes(@PathVariable long categoryId) { return ok(catalog.attributes(categoryId)); }
    @PostMapping("/categories/{categoryId}/attributes") public ApiResponse<Attribute> createAttribute(@PathVariable long categoryId, @Valid @RequestBody AttributeInput input) { return ok(catalog.saveAttribute(categoryId, null, input)); }
    @PutMapping("/categories/{categoryId}/attributes/{id}") public ApiResponse<Attribute> updateAttribute(@PathVariable long categoryId, @PathVariable long id, @Valid @RequestBody AttributeInput input) { return ok(catalog.saveAttribute(categoryId, id, input)); }
    @DeleteMapping("/categories/{categoryId}/attributes/{id}") public ApiResponse<Void> deleteAttribute(@PathVariable long categoryId, @PathVariable long id) { catalog.deleteAttribute(categoryId, id); return ok(null); }
    @GetMapping("/products") public ApiResponse<ProductPage> products(@RequestParam(defaultValue = "") String query,
            @RequestParam(defaultValue = "0") long categoryId, @RequestParam(defaultValue = "0") long brandId,
            @RequestParam(defaultValue = "") String status, @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) { return ok(catalog.products(query, categoryId, brandId, status, page, size)); }
    @GetMapping("/products/{id}") public ApiResponse<ProductDetail> detail(@PathVariable long id) { return ok(catalog.detail(id)); }
    @PostMapping("/products") public ApiResponse<Product> createProduct(@Valid @RequestBody ProductInput input) { return ok(catalog.saveProduct(null, input)); }
    @PutMapping("/products/{id}") public ApiResponse<Product> updateProduct(@PathVariable long id, @Valid @RequestBody ProductInput input) { return ok(catalog.saveProduct(id, input)); }
    @DeleteMapping("/products/{id}") public ApiResponse<Void> hideProduct(@PathVariable long id) { catalog.hideProduct(id); return ok(null); }
    @PostMapping("/products/{productId}/variants") public ApiResponse<Variant> createVariant(@PathVariable long productId, @Valid @RequestBody VariantInput input) { return ok(catalog.saveVariant(productId, null, input)); }
    @PutMapping("/products/{productId}/variants/{id}") public ApiResponse<Variant> updateVariant(@PathVariable long productId, @PathVariable long id, @Valid @RequestBody VariantInput input) { return ok(catalog.saveVariant(productId, id, input)); }
    @DeleteMapping("/products/{productId}/variants/{id}") public ApiResponse<Void> hideVariant(@PathVariable long productId, @PathVariable long id) { catalog.hideVariant(productId, id); return ok(null); }
    @PutMapping("/products/{productId}/images") public ApiResponse<List<Image>> images(@PathVariable long productId, @Valid @RequestBody ImagesInput input) { return ok(catalog.images(productId, input)); }
    @PutMapping("/products/{productId}/specifications") public ApiResponse<List<Specification>> specifications(@PathVariable long productId, @Valid @RequestBody SpecificationsInput input) { return ok(catalog.specifications(productId, input)); }
}
