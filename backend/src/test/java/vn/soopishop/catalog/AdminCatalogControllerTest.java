package vn.soopishop.catalog;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import vn.soopishop.common.*;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.security.*;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.user.*;
import vn.soopishop.verify.DatabaseVerifier;
import java.time.Instant;
import java.util.List;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(AdminCatalogController.class)
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, TraceIdFilter.class, CatalogExceptionHandler.class})
class AdminCatalogControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean CatalogService catalog;
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean DatabaseVerifier verifier;
    private static final String CATEGORY = "{\"name\":\"CPU\",\"slug\":\"cpu\",\"active\":true}";
    private static final String BRAND = "{\"name\":\"Intel\",\"slug\":\"intel\",\"active\":true}";
    private static final String ATTRIBUTE = "{\"name\":\"Core\",\"code\":\"cores\",\"dataType\":\"NUMBER\",\"filterable\":true,\"displayOrder\":0}";
    private static final String PRODUCT = "{\"categoryId\":1,\"brandId\":1,\"name\":\"CPU\",\"slug\":\"cpu\",\"warrantyMonths\":36,\"conditionType\":\"NEW_FULLBOX\",\"status\":\"INACTIVE\"}";
    private static final String VARIANT = "{\"sku\":\"CPU-01\",\"variantName\":\"Box\",\"listPrice\":100,\"salePrice\":90,\"lowStockThreshold\":5,\"active\":true}";
    private record Endpoint(String method, String path, String body) {}
    private List<Endpoint> endpoints() {
        return List.of(new Endpoint("GET", "/categories", null), new Endpoint("POST", "/categories", CATEGORY),
                new Endpoint("PUT", "/categories/1", CATEGORY), new Endpoint("DELETE", "/categories/1", null),
                new Endpoint("GET", "/brands", null), new Endpoint("POST", "/brands", BRAND),
                new Endpoint("PUT", "/brands/1", BRAND), new Endpoint("DELETE", "/brands/1", null),
                new Endpoint("GET", "/categories/1/attributes", null), new Endpoint("POST", "/categories/1/attributes", ATTRIBUTE),
                new Endpoint("PUT", "/categories/1/attributes/1", ATTRIBUTE), new Endpoint("DELETE", "/categories/1/attributes/1", null),
                new Endpoint("GET", "/products", null), new Endpoint("GET", "/products/1", null),
                new Endpoint("POST", "/products", PRODUCT), new Endpoint("PUT", "/products/1", PRODUCT), new Endpoint("DELETE", "/products/1", null),
                new Endpoint("POST", "/products/1/variants", VARIANT), new Endpoint("PUT", "/products/1/variants/1", VARIANT),
                new Endpoint("DELETE", "/products/1/variants/1", null), new Endpoint("PUT", "/products/1/images", "{\"items\":[]}"),
                new Endpoint("PUT", "/products/1/specifications", "{\"items\":[]}"));
    }
    @BeforeEach void setup() {
        for (User.Role role : User.Role.values()) {
            String token = role.name().toLowerCase();
            when(decoder.decode(token)).thenReturn(Jwt.withTokenValue(token).header("alg", "RS256").subject("user_" + token)
                    .issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
            User user = new User(); user.setId(1L); user.setRole(role); user.setStatus(User.Status.ACTIVE);
            when(accounts.loadOrProvision("user_" + token)).thenReturn(user);
        }
    }
    @Test void everyCatalogEndpointRequiresAdmin() throws Exception {
        for (String token : List.of("", "customer", "staff")) for (Endpoint endpoint : endpoints()) {
            var request = request(org.springframework.http.HttpMethod.valueOf(endpoint.method()), "/api/v1/admin" + endpoint.path());
            if (!token.isEmpty()) request.header("Authorization", "Bearer " + token);
            if (endpoint.body() != null) request.contentType("application/json").content(endpoint.body());
            mvc.perform(request).andExpect(status().is(token.isEmpty() ? 401 : 403));
        }
        verifyNoInteractions(catalog);
    }
    @Test void adminCanReachEveryCatalogEndpoint() throws Exception {
        for (Endpoint endpoint : endpoints()) {
            var request = request(org.springframework.http.HttpMethod.valueOf(endpoint.method()), "/api/v1/admin" + endpoint.path())
                    .header("Authorization", "Bearer admin");
            if (endpoint.body() != null) request.contentType("application/json").content(endpoint.body());
            mvc.perform(request).andExpect(status().isOk()).andExpect(jsonPath("$.success").value(true));
        }
    }
    @Test void invalidPriceAndUnknownStatusAreRejectedBeforeService() throws Exception {
        for (String body : List.of(VARIANT.replace("\"salePrice\":90", "\"salePrice\":-1"), VARIANT.replace("\"listPrice\":100", "\"listPrice\":-1"))) {
            mvc.perform(post("/api/v1/admin/products/1/variants").header("Authorization", "Bearer admin").contentType("application/json").content(body))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }
        for (String value : List.of("\"DELETED\"", "2", "\"2\"")) {
            mvc.perform(post("/api/v1/admin/products").header("Authorization", "Bearer admin").contentType("application/json")
                            .content(PRODUCT.replace("\"INACTIVE\"", value))).andExpect(status().isBadRequest());
        }
        verifyNoInteractions(catalog);
    }
    @Test void invalidNestedImagesAndSpecsAreRejected() throws Exception {
        for (String body : List.of("{\"items\":[null]}", "{\"items\":[{\"imageUrl\":\"javascript:alert(1)\",\"primaryImage\":true,\"sortOrder\":0}]}")) {
            mvc.perform(put("/api/v1/admin/products/1/images").header("Authorization", "Bearer admin").contentType("application/json").content(body))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(put("/api/v1/admin/products/1/specifications").header("Authorization", "Bearer admin")
                        .contentType("application/json").content("{\"items\":[{\"specAttributeId\":1,\"valueText\":\" \"}]}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(catalog);
    }
    @Test void duplicateSkuUsesConflictEnvelope() throws Exception {
        when(catalog.saveVariant(eq(1L), isNull(), any())).thenThrow(new BusinessException(ErrorCode.CATALOG_DUPLICATE_SKU));
        mvc.perform(post("/api/v1/admin/products/1/variants").header("Authorization", "Bearer admin").contentType("application/json").content(VARIANT))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error.code").value("CATALOG_DUPLICATE_SKU"));
    }
}
