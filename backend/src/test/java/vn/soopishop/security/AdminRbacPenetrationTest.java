package vn.soopishop.security;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.context.annotation.Import;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import vn.soopishop.catalog.AdminCatalogController;
import vn.soopishop.catalog.CatalogService;
import vn.soopishop.common.GlobalExceptionHandler;
import vn.soopishop.common.PageMeta;
import vn.soopishop.common.TraceIdFilter;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.dashboard.DashboardController;
import vn.soopishop.dashboard.DashboardService;
import vn.soopishop.inventory.InventoryController;
import vn.soopishop.inventory.InventoryDtos.InventorySkuPage;
import vn.soopishop.inventory.InventoryDtos.InventoryTransactionPage;
import vn.soopishop.inventory.InventoryService;
import vn.soopishop.media.AdminImageController;
import vn.soopishop.media.ImageStorageService;
import vn.soopishop.order.AdminOrderController;
import vn.soopishop.order.OrderController;
import vn.soopishop.order.OrderService;
import vn.soopishop.review.AdminReviewController;
import vn.soopishop.review.ReviewDtos.AdminReviewList;
import vn.soopishop.review.ReviewService;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.user.AdminUserController;
import vn.soopishop.user.AdminUserService;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.voucher.AdminVoucherController;
import vn.soopishop.voucher.VoucherDtos.VoucherPage;
import vn.soopishop.voucher.VoucherService;

import java.lang.reflect.Method;
import java.time.Instant;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * N1-48 System Security Penetration Test (QM-SEC-03, BR-AUTH-02):
 * Covers 100% of Admin & Staff endpoints across all 8 management controllers against 6 security actors:
 * Guest, Forged JWT, Expired JWT, Customer (including spoofed JWT role claim), Locked Admin, Staff, and Admin.
 * Dynamically verifies via RequestMappingHandlerMapping that no management endpoint can be added without coverage.
 */
@WebMvcTest(controllers = {
        AdminCatalogController.class,
        AdminImageController.class,
        AdminUserController.class,
        AdminVoucherController.class,
        AdminReviewController.class,
        AdminOrderController.class,
        OrderController.class,
        InventoryController.class,
        DashboardController.class
})
@Import({
        SecurityConfig.class,
        ClerkJwtAuthenticationConverter.class,
        SecurityErrorHandler.class,
        GlobalExceptionHandler.class,
        TraceIdFilter.class
})
class AdminRbacPenetrationTest {

    enum AccessLevel { ADMIN_ONLY, STAFF_OR_ADMIN }

    record EndpointSpec(HttpMethod method, String pattern, String samplePath, AccessLevel access, String body, String multipartField) {
        EndpointSpec(HttpMethod method, String pattern, String samplePath, AccessLevel access, String body) {
            this(method, pattern, samplePath, access, body, null);
        }

        String key() {
            return method.name() + " " + pattern;
        }
    }

    private static final List<EndpointSpec> MANAGEMENT_ENDPOINTS = List.of(
            // AdminCatalogController (22 endpoints — ADMIN only)
            new EndpointSpec(HttpMethod.GET, "/api/v1/admin/categories", "/api/v1/admin/categories", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.POST, "/api/v1/admin/categories", "/api/v1/admin/categories", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.PUT, "/api/v1/admin/categories/{id}", "/api/v1/admin/categories/1", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.DELETE, "/api/v1/admin/categories/{id}", "/api/v1/admin/categories/1", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.GET, "/api/v1/admin/brands", "/api/v1/admin/brands", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.POST, "/api/v1/admin/brands", "/api/v1/admin/brands", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.PUT, "/api/v1/admin/brands/{id}", "/api/v1/admin/brands/1", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.DELETE, "/api/v1/admin/brands/{id}", "/api/v1/admin/brands/1", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.GET, "/api/v1/admin/categories/{categoryId}/attributes", "/api/v1/admin/categories/1/attributes", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.POST, "/api/v1/admin/categories/{categoryId}/attributes", "/api/v1/admin/categories/1/attributes", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.PUT, "/api/v1/admin/categories/{categoryId}/attributes/{id}", "/api/v1/admin/categories/1/attributes/2", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.DELETE, "/api/v1/admin/categories/{categoryId}/attributes/{id}", "/api/v1/admin/categories/1/attributes/2", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.GET, "/api/v1/admin/products", "/api/v1/admin/products", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.GET, "/api/v1/admin/products/{id}", "/api/v1/admin/products/1", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.POST, "/api/v1/admin/products", "/api/v1/admin/products", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.PUT, "/api/v1/admin/products/{id}", "/api/v1/admin/products/1", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.DELETE, "/api/v1/admin/products/{id}", "/api/v1/admin/products/1", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.POST, "/api/v1/admin/products/{productId}/variants", "/api/v1/admin/products/1/variants", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.PUT, "/api/v1/admin/products/{productId}/variants/{id}", "/api/v1/admin/products/1/variants/2", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.DELETE, "/api/v1/admin/products/{productId}/variants/{id}", "/api/v1/admin/products/1/variants/2", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.PUT, "/api/v1/admin/products/{productId}/images", "/api/v1/admin/products/1/images", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.PUT, "/api/v1/admin/products/{productId}/specifications", "/api/v1/admin/products/1/specifications", AccessLevel.ADMIN_ONLY, "{}"),
            // AdminImageController (1 endpoint — ADMIN only)
            new EndpointSpec(HttpMethod.POST, "/api/v1/admin/images", "/api/v1/admin/images", AccessLevel.ADMIN_ONLY, null, "file"),
            // AdminUserController (3 endpoints — ADMIN only)
            new EndpointSpec(HttpMethod.GET, "/api/v1/admin/users", "/api/v1/admin/users", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.PATCH, "/api/v1/admin/users/{id}/role", "/api/v1/admin/users/1/role", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.PATCH, "/api/v1/admin/users/{id}/status", "/api/v1/admin/users/1/status", AccessLevel.ADMIN_ONLY, "{}"),
            // AdminVoucherController (5 endpoints — ADMIN only)
            new EndpointSpec(HttpMethod.GET, "/api/v1/admin/vouchers", "/api/v1/admin/vouchers", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.GET, "/api/v1/admin/vouchers/{id}", "/api/v1/admin/vouchers/1", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.POST, "/api/v1/admin/vouchers", "/api/v1/admin/vouchers", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.PUT, "/api/v1/admin/vouchers/{id}", "/api/v1/admin/vouchers/1", AccessLevel.ADMIN_ONLY, "{}"),
            new EndpointSpec(HttpMethod.PATCH, "/api/v1/admin/vouchers/{id}/status", "/api/v1/admin/vouchers/1/status", AccessLevel.ADMIN_ONLY, "{}"),
            // AdminReviewController (2 endpoints — ADMIN only)
            new EndpointSpec(HttpMethod.GET, "/api/v1/admin/reviews", "/api/v1/admin/reviews", AccessLevel.ADMIN_ONLY, null),
            new EndpointSpec(HttpMethod.PATCH, "/api/v1/admin/reviews/{reviewId}/visibility", "/api/v1/admin/reviews/1/visibility", AccessLevel.ADMIN_ONLY, "{}"),
            // AdminOrderController (3 endpoints — STAFF or ADMIN)
            new EndpointSpec(HttpMethod.GET, "/api/v1/admin/orders", "/api/v1/admin/orders", AccessLevel.STAFF_OR_ADMIN, null),
            new EndpointSpec(HttpMethod.GET, "/api/v1/admin/orders/{orderId}", "/api/v1/admin/orders/1", AccessLevel.STAFF_OR_ADMIN, null),
            new EndpointSpec(HttpMethod.PUT, "/api/v1/admin/orders/{orderId}/status", "/api/v1/admin/orders/1/status", AccessLevel.STAFF_OR_ADMIN, "{}"),
            // OrderController status transition (1 endpoint — STAFF or ADMIN)
            new EndpointSpec(HttpMethod.PUT, "/api/v1/orders/{orderId}/status", "/api/v1/orders/1/status", AccessLevel.STAFF_OR_ADMIN, "{}"),
            // InventoryController (4 endpoints — STAFF or ADMIN)
            new EndpointSpec(HttpMethod.GET, "/api/v1/inventory/skus", "/api/v1/inventory/skus", AccessLevel.STAFF_OR_ADMIN, null),
            new EndpointSpec(HttpMethod.POST, "/api/v1/inventory/stock-in", "/api/v1/inventory/stock-in", AccessLevel.STAFF_OR_ADMIN, "{}"),
            new EndpointSpec(HttpMethod.POST, "/api/v1/inventory/adjustments", "/api/v1/inventory/adjustments", AccessLevel.STAFF_OR_ADMIN, "{}"),
            new EndpointSpec(HttpMethod.GET, "/api/v1/inventory/transactions", "/api/v1/inventory/transactions", AccessLevel.STAFF_OR_ADMIN, null),
            // DashboardController (1 endpoint — STAFF or ADMIN)
            new EndpointSpec(HttpMethod.GET, "/api/v1/staff/dashboard/summary", "/api/v1/staff/dashboard/summary", AccessLevel.STAFF_OR_ADMIN, null)
    );

    @Autowired MockMvc mvc;
    @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping handlerMapping;
    @MockitoBean JwtDecoder jwtDecoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean CatalogService catalogService;
    @MockitoBean ImageStorageService imageStorageService;
    @MockitoBean AdminUserService adminUserService;
    @MockitoBean VoucherService voucherService;
    @MockitoBean ReviewService reviewService;
    @MockitoBean OrderService orderService;
    @MockitoBean InventoryService inventoryService;
    @MockitoBean DashboardService dashboardService;
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean vn.soopishop.verify.DatabaseVerifier dbVerifier;

    @BeforeEach
    void configureActors() {
        for (User.Role role : User.Role.values()) {
            String token = role.name().toLowerCase();
            when(jwtDecoder.decode(token)).thenReturn(jwt("user_" + token, Map.of()));
            when(accounts.loadOrProvision("user_" + token)).thenReturn(user(role, User.Status.ACTIVE));
        }
        // Customer token carrying spoofed ADMIN claims in JWT payload: DB role must win (BR-AUTH-02).
        when(jwtDecoder.decode("customer-spoofed-admin"))
                .thenReturn(jwt("user_customer", Map.of("role", "ADMIN", "roles", List.of("ROLE_ADMIN"))));
        when(jwtDecoder.decode("locked-admin")).thenReturn(jwt("user_locked_admin", Map.of()));
        when(accounts.loadOrProvision("user_locked_admin")).thenReturn(user(User.Role.ADMIN, User.Status.LOCKED));
        when(jwtDecoder.decode("locked-staff")).thenReturn(jwt("user_locked_staff", Map.of()));
        when(accounts.loadOrProvision("user_locked_staff")).thenReturn(user(User.Role.STAFF, User.Status.LOCKED));
        when(jwtDecoder.decode("forged")).thenThrow(new BadJwtException("Invalid signature"));
        when(jwtDecoder.decode("expired")).thenThrow(new BadJwtException("Jwt expired at 2026-11-30T00:00:00Z"));

        // Stub list endpoints so authorized probes return clean 200 responses instead of NPE 500 stacktraces.
        when(voucherService.list(any(), any(), any(), anyInt(), anyInt()))
                .thenReturn(new VoucherPage(List.of(), 0, 20, 0, 0));
        when(reviewService.listAdminReviews(any(), any(), any(), any(), any(), any(), any(), any(), anyInt(), anyInt()))
                .thenReturn(new ReviewService.AdminReviewResult(new AdminReviewList(List.of()), PageMeta.of(0, 20, 0, "createdAt,desc")));
        when(inventoryService.listSkus(any(), any(), any(), any(), any(), anyInt(), anyInt()))
                .thenReturn(new InventoryService.InventorySkuResult(
                        new InventorySkuPage(List.of(), 0, 20, 0, 0, 0, 0),
                        PageMeta.of(0, 20, 0, "outOfStock,desc;lowStock,desc;stockQuantity,asc")));
        when(inventoryService.listTransactions(any(), any(), any(), any(), anyInt(), anyInt()))
                .thenReturn(new InventoryTransactionPage(List.of(), 0, 20, 0, 0));
        when(imageStorageService.uploadImage(any()))
                .thenReturn("https://res.cloudinary.com/demo/image/upload/v1/probe.png");
    }

    @Test
    void penetrationMatrixCovers100PercentOfRegisteredManagementEndpoints() throws ClassNotFoundException {
        // 1. Scan ALL production @RestController classes in vn.soopishop so newly added controllers
        // (whether under /admin, /staff, /inventory or using ADMIN/STAFF @PreAuthorize anywhere) cannot slip past CI.
        ClassPathScanningCandidateComponentProvider scanner = new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(RestController.class));

        Set<Class<?>> testedControllers = new LinkedHashSet<>(
                Arrays.asList(AdminRbacPenetrationTest.class.getAnnotation(WebMvcTest.class).controllers()));
        Set<String> classpathManagementEndpoints = new LinkedHashSet<>();

        for (BeanDefinition bd : scanner.findCandidateComponents("vn.soopishop")) {
            Class<?> controllerClass = Class.forName(bd.getBeanClassName());
            if (controllerClass.isMemberClass() || controllerClass.getSimpleName().endsWith("Test")) {
                continue;
            }
            RequestMapping classMapping = AnnotatedElementUtils.findMergedAnnotation(controllerClass, RequestMapping.class);
            String[] classPaths = (classMapping != null && classMapping.path().length > 0)
                    ? classMapping.path()
                    : new String[]{""};
            PreAuthorize classAuth = AnnotatedElementUtils.findMergedAnnotation(controllerClass, PreAuthorize.class);

            boolean hasManagementEndpoint = false;
            for (Method method : controllerClass.getDeclaredMethods()) {
                RequestMapping methodMapping = AnnotatedElementUtils.findMergedAnnotation(method, RequestMapping.class);
                if (methodMapping == null) {
                    continue;
                }
                PreAuthorize methodAuth = AnnotatedElementUtils.findMergedAnnotation(method, PreAuthorize.class);
                String authExpr = methodAuth != null ? methodAuth.value()
                        : (classAuth != null ? classAuth.value() : "");
                boolean authTargetsManagement = authExpr.contains("ADMIN") || authExpr.contains("STAFF");

                String[] methodPaths = methodMapping.path().length > 0 ? methodMapping.path() : new String[]{""};
                RequestMethod[] httpMethods = methodMapping.method().length > 0
                        ? methodMapping.method()
                        : new RequestMethod[]{RequestMethod.GET};

                for (String base : classPaths) {
                    for (String sub : methodPaths) {
                        String fullPath = joinPaths(base, sub);
                        boolean pathTargetsManagement = fullPath.startsWith("/api/v1/admin/")
                                || fullPath.equals("/api/v1/admin")
                                || fullPath.startsWith("/api/v1/staff/")
                                || fullPath.equals("/api/v1/staff")
                                || fullPath.startsWith("/api/v1/inventory/")
                                || fullPath.equals("/api/v1/inventory");
                        if (pathTargetsManagement || authTargetsManagement) {
                            hasManagementEndpoint = true;
                            for (RequestMethod m : httpMethods) {
                                classpathManagementEndpoints.add(m.name() + " " + fullPath);
                            }
                        }
                    }
                }
            }
            if (hasManagementEndpoint) {
                assertTrue(testedControllers.contains(controllerClass),
                        "Management controller " + controllerClass.getName()
                                + " is not included in AdminRbacPenetrationTest @WebMvcTest(controllers = ...)");
            }
        }

        // 2. Also verify against live Spring MVC RequestMappingHandlerMapping.
        Set<String> registered = new LinkedHashSet<>();
        for (RequestMappingInfo info : handlerMapping.getHandlerMethods().keySet()) {
            Set<String> patterns = info.getPatternValues();
            Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
            for (String pattern : patterns) {
                boolean isManagement = pattern.startsWith("/api/v1/admin/")
                        || pattern.startsWith("/api/v1/staff/")
                        || pattern.startsWith("/api/v1/inventory/")
                        || pattern.equals("/api/v1/orders/{orderId}/status");
                if (isManagement) {
                    for (RequestMethod m : methods) {
                        registered.add(m.name() + " " + pattern);
                    }
                }
            }
        }
        Set<String> covered = new LinkedHashSet<>();
        for (EndpointSpec spec : MANAGEMENT_ENDPOINTS) {
            covered.add(spec.key());
        }
        assertEquals(classpathManagementEndpoints, covered,
                "Every Admin/Staff endpoint across ALL @RestController classes in vn.soopishop must be covered in MANAGEMENT_ENDPOINTS");
        assertEquals(registered, covered,
                "Every Admin/Staff endpoint registered in Spring MVC must be listed in MANAGEMENT_ENDPOINTS");
    }

    @Test
    void allManagementEndpointsDeclareExpectedPreAuthorizeAnnotation() {
        Map<String, EndpointSpec> specByKey = new LinkedHashMap<>();
        for (EndpointSpec spec : MANAGEMENT_ENDPOINTS) {
            specByKey.put(spec.key(), spec);
        }

        Set<String> verified = new LinkedHashSet<>();
        for (Map.Entry<RequestMappingInfo, HandlerMethod> entry : handlerMapping.getHandlerMethods().entrySet()) {
            RequestMappingInfo info = entry.getKey();
            HandlerMethod handlerMethod = entry.getValue();
            for (String pattern : info.getPatternValues()) {
                for (RequestMethod method : info.getMethodsCondition().getMethods()) {
                    String key = method.name() + " " + pattern;
                    EndpointSpec spec = specByKey.get(key);
                    if (spec == null) {
                        continue;
                    }
                    PreAuthorize methodAuth = AnnotatedElementUtils.findMergedAnnotation(
                            handlerMethod.getMethod(), PreAuthorize.class);
                    PreAuthorize classAuth = AnnotatedElementUtils.findMergedAnnotation(
                            handlerMethod.getBeanType(), PreAuthorize.class);
                    PreAuthorize effective = methodAuth != null ? methodAuth : classAuth;
                    assertNotNull(effective,
                            "Management endpoint " + key + " on "
                                    + handlerMethod.getBeanType().getSimpleName() + "#" + handlerMethod.getMethod().getName()
                                    + " must declare @PreAuthorize for method-level defense-in-depth");

                    String normalized = effective.value().replaceAll("\\s+", "");
                    if (spec.access() == AccessLevel.ADMIN_ONLY) {
                        assertTrue(
                                normalized.equals("hasRole('ADMIN')") || normalized.equals("hasAuthority('ROLE_ADMIN')"),
                                "ADMIN_ONLY endpoint " + key + " must require ADMIN role via @PreAuthorize, found: " + effective.value());
                    } else {
                        assertTrue(
                                normalized.equals("hasAnyRole('STAFF','ADMIN')")
                                        || normalized.equals("hasAnyRole('ADMIN','STAFF')"),
                                "STAFF_OR_ADMIN endpoint " + key + " must require STAFF or ADMIN via @PreAuthorize, found: " + effective.value());
                    }
                    verified.add(key);
                }
            }
        }
        assertEquals(specByKey.keySet(), verified,
                "Every management endpoint must be verified for method/class @PreAuthorize");
    }

    private static String joinPaths(String base, String sub) {
        String a = base == null ? "" : base.trim();
        String b = sub == null ? "" : sub.trim();
        if (a.endsWith("/")) a = a.substring(0, a.length() - 1);
        if (!b.isEmpty() && !b.startsWith("/")) b = "/" + b;
        String combined = a + b;
        return combined.isEmpty() ? "/" : combined;
    }

    @Test
    void unauthenticatedForgedAndExpiredRequestsAreBlockedOn100PercentOfManagementEndpoints() throws Exception {
        for (EndpointSpec spec : MANAGEMENT_ENDPOINTS) {
            mvc.perform(buildRequest(spec, null))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.success").value(false))
                    .andExpect(jsonPath("$.traceId").isNotEmpty())
                    .andExpect(jsonPath("$.error.code").value("AUTH_UNAUTHORIZED"));

            mvc.perform(buildRequest(spec, "forged"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("AUTH_UNAUTHORIZED"));

            mvc.perform(buildRequest(spec, "expired"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("AUTH_TOKEN_EXPIRED"));
        }
        verifyNoInteractions(imageStorageService);
    }

    @Test
    void customerSpoofedAdminAndLockedAdminAreBlockedOn100PercentOfManagementEndpoints() throws Exception {
        for (EndpointSpec spec : MANAGEMENT_ENDPOINTS) {
            mvc.perform(buildRequest(spec, "customer"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.success").value(false))
                    .andExpect(jsonPath("$.traceId").isNotEmpty())
                    .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));

            mvc.perform(buildRequest(spec, "customer-spoofed-admin"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));

            mvc.perform(buildRequest(spec, "locked-admin"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("AUTH_ACCOUNT_LOCKED"));

            mvc.perform(buildRequest(spec, "locked-staff"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("AUTH_ACCOUNT_LOCKED"));
        }
        verifyNoInteractions(imageStorageService);
    }

    @Test
    void staffIsBlockedFromAdminOnlyEndpointsAndAllowedOnStaffEndpoints() throws Exception {
        for (EndpointSpec spec : MANAGEMENT_ENDPOINTS) {
            if (spec.access() == AccessLevel.ADMIN_ONLY) {
                mvc.perform(buildRequest(spec, "staff"))
                        .andExpect(status().isForbidden())
                        .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));
            } else {
                int statusCode = mvc.perform(buildRequest(spec, "staff"))
                        .andReturn().getResponse().getStatus();
                assertNotEquals(401, statusCode, "Staff must not get 401 on " + spec.key());
                assertNotEquals(403, statusCode, "Staff must not get 403 on " + spec.key());
            }
        }
        verifyNoInteractions(imageStorageService);
    }

    @Test
    void adminPassesSecurityOn100PercentOfManagementEndpoints() throws Exception {
        for (EndpointSpec spec : MANAGEMENT_ENDPOINTS) {
            int statusCode = mvc.perform(buildRequest(spec, "admin"))
                    .andReturn().getResponse().getStatus();
            assertNotEquals(401, statusCode, "Admin must not get 401 on " + spec.key());
            assertNotEquals(403, statusCode, "Admin must not get 403 on " + spec.key());
        }
    }

    private static MockHttpServletRequestBuilder buildRequest(EndpointSpec spec, String bearerToken) {
        MockHttpServletRequestBuilder req;
        if (spec.multipartField() != null) {
            MockMultipartFile part = new MockMultipartFile(
                    spec.multipartField(), "probe.png", MediaType.IMAGE_PNG_VALUE, new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47});
            req = multipart(spec.method(), spec.samplePath()).file(part);
        } else {
            req = request(spec.method(), spec.samplePath());
            if (spec.body() != null) {
                req.contentType(MediaType.APPLICATION_JSON).content(spec.body());
            }
        }
        if (bearerToken != null) {
            req.header("Authorization", "Bearer " + bearerToken);
        }
        return req;
    }

    private static Jwt jwt(String sub, Map<String, Object> extraClaims) {
        Jwt.Builder builder = Jwt.withTokenValue("t")
                .header("alg", "RS256")
                .subject(sub)
                .issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(60));
        extraClaims.forEach(builder::claim);
        return builder.build();
    }

    private static User user(User.Role role, User.Status status) {
        User u = new User();
        u.setId(1L);
        u.setClerkUserId("user_" + role.name().toLowerCase());
        u.setFullName("Test " + role);
        u.setEmail(role.name().toLowerCase() + "@example.com");
        u.setRole(role);
        u.setStatus(status);
        return u;
    }
}
