package vn.soopishop.security;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.clerk.ClerkUser;
import vn.soopishop.clerk.ClerkWebhookController;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.GlobalExceptionHandler;
import vn.soopishop.common.TraceIdFilter;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.order.OrderController;
import vn.soopishop.order.OrderService;
import vn.soopishop.payment.MockPaymentController;
import vn.soopishop.payment.PaymentConfiguration;
import vn.soopishop.payment.PaymentController;
import vn.soopishop.payment.PaymentDtos.CreatePaymentRequest;
import vn.soopishop.payment.PaymentDtos.PaymentAttemptResponse;
import vn.soopishop.payment.PaymentDtos.PaymentReturnInfo;
import vn.soopishop.payment.PaymentDtos.Provider;
import vn.soopishop.payment.PaymentDtos.Result;
import vn.soopishop.payment.PaymentDtos.VnPayIpnResponse;
import vn.soopishop.payment.PaymentService;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.user.UserController;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * N1-26 acceptance: admin/staff endpoints enforce RBAC on the backend with clear 401/403,
 * locked accounts are refused, webhook is signature-checked. Real security chain, mocked JWT decoder + DB.
 */
@WebMvcTest(controllers = {UserController.class, ClerkWebhookController.class, OrderController.class,
        PaymentController.class, MockPaymentController.class, SecurityRbacTest.ProbeController.class})
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, TraceIdFilter.class, PaymentConfiguration.class,
        SecurityRbacTest.ProbeController.class})
@TestPropertySource(properties = {
        "app.clerk.webhook-secret=" + SecurityRbacTest.WEBHOOK_SECRET,
        "app.payment.frontend-result-url=https://shop.example.test/payment/result"
})
class SecurityRbacTest {

    static final String WEBHOOK_SECRET = "whsec_dGVzdC1zZWNyZXQtMDEyMzQ1Njc4OQ==";

    @RestController
    static class ProbeController {
        @PreAuthorize("hasRole('ADMIN')")
        @GetMapping("/api/v1/probe/admin-capability")
        String admin() { return "ok"; }

        @PreAuthorize("hasAnyRole('STAFF', 'ADMIN')")
        @GetMapping("/api/v1/probe/staff-capability")
        String staff() { return "ok"; }
    }

    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder jwtDecoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean OrderService orderService;
    @MockitoBean PaymentService paymentService;
    // SoopiShopApplication's CLI runner bean needs these; not part of this slice.
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean vn.soopishop.verify.DatabaseVerifier dbVerifier;

    @BeforeEach
    void users() {
        for (User.Role role : User.Role.values()) {
            String token = role.name().toLowerCase();
            when(jwtDecoder.decode(token)).thenReturn(jwt("user_" + token));
            when(accounts.loadOrProvision("user_" + token)).thenReturn(user(role, User.Status.ACTIVE));
        }
        when(jwtDecoder.decode("locked")).thenReturn(jwt("user_locked"));
        when(accounts.loadOrProvision("user_locked")).thenReturn(user(User.Role.ADMIN, User.Status.LOCKED));
        when(jwtDecoder.decode("fresh")).thenReturn(jwt("user_fresh"));
        when(accounts.loadOrProvision("user_fresh"))
                .thenThrow(new BusinessException(ErrorCode.AUTH_USER_NOT_SYNCED, null, Map.of("retryAfterMs", 1000)));
        when(jwtDecoder.decode("expired")).thenThrow(new BadJwtException("Jwt expired at 2026-11-30T00:00:00Z"));
        when(jwtDecoder.decode("forged")).thenThrow(new BadJwtException("Signed JWT rejected: Invalid signature"));
    }

    @Test
    void guestWithoutTokenGets401Envelope() throws Exception {
        mvc.perform(get("/api/v1/users/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().exists(TraceIdFilter.HEADER))
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("AUTH_UNAUTHORIZED"))
                .andExpect(jsonPath("$.path").value("/api/v1/users/me"))
                .andExpect(jsonPath("$.traceId").isNotEmpty());
        mvc.perform(get("/api/v1/probe/admin-capability")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/probe/staff-capability")).andExpect(status().isUnauthorized());
    }

    @Test
    void profileAcceptsPreflightAndAuthenticatedRequestsFromDefaultFrontendOrigins() throws Exception {
        for (String origin : List.of("http://localhost:5173", "http://localhost:3000")) {
            mvc.perform(options("/api/v1/users/me")
                            .header(HttpHeaders.ORIGIN, origin)
                            .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "GET")
                            .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "Authorization, Content-Type"))
                    .andExpect(status().isOk())
                    .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, origin))
                    .andExpect(header().exists(HttpHeaders.ACCESS_CONTROL_ALLOW_HEADERS));

            mvc.perform(get("/api/v1/users/me").header(HttpHeaders.ORIGIN, origin))
                    .andExpect(status().isUnauthorized())
                    .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, origin));

            mvc.perform(get("/api/v1/users/me")
                            .header(HttpHeaders.ORIGIN, origin)
                            .header(HttpHeaders.AUTHORIZATION, "Bearer admin"))
                    .andExpect(status().isOk())
                    .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, origin))
                    .andExpect(jsonPath("$.data.role").value("ADMIN"));
        }
    }

    @Test
    void profileRejectsPreflightFromUnknownOrigins() throws Exception {
        mvc.perform(options("/api/v1/users/me")
                        .header(HttpHeaders.ORIGIN, "https://other.example")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "GET")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "Authorization"))
                .andExpect(status().isForbidden())
                .andExpect(header().doesNotExist(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN));
    }

    @Test
    void forgedAndExpiredTokensGet401WithDistinctCodes() throws Exception {
        mvc.perform(get("/api/v1/users/me").header("Authorization", "Bearer forged"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTH_UNAUTHORIZED"));
        mvc.perform(get("/api/v1/users/me").header("Authorization", "Bearer expired"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTH_TOKEN_EXPIRED"));
    }

    @Test
    void customerIsForbiddenFromAdminAndStaff() throws Exception {
        expect("customer", "/api/v1/probe/admin-capability", 403, "AUTH_FORBIDDEN");
        expect("customer", "/api/v1/probe/staff-capability", 403, "AUTH_FORBIDDEN");
        mvc.perform(get("/api/v1/users/me").header("Authorization", "Bearer customer"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.role").value("CUSTOMER"));
    }

    @Test
    void staffReachesStaffButNotAdmin() throws Exception {
        expect("staff", "/api/v1/probe/staff-capability", 200, null);
        expect("staff", "/api/v1/probe/admin-capability", 403, "AUTH_FORBIDDEN");
    }

    @Test
    void adminReachesBoth() throws Exception {
        expect("admin", "/api/v1/probe/admin-capability", 200, null);
        expect("admin", "/api/v1/probe/staff-capability", 200, null);
    }

    @Test
    void customerCanReadOnlyCustomerOrderRoutes() throws Exception {
        expect("customer", "/api/v1/orders", 200, null);
        verify(orderService).customerOrders(eq("user_customer"), eq(null), eq(0), eq(20));
        expect("customer", "/api/v1/orders/31", 200, null);
        verify(orderService).customerOrder("user_customer", 31L);
    }

    @Test
    void staffAndAdminCannotUseCustomerOrderReadRoutes() throws Exception {
        expect("staff", "/api/v1/orders", 403, "AUTH_FORBIDDEN");
        expect("staff", "/api/v1/orders/31", 403, "AUTH_FORBIDDEN");
        expect("admin", "/api/v1/orders", 403, "AUTH_FORBIDDEN");
        expect("admin", "/api/v1/orders/31", 403, "AUTH_FORBIDDEN");
    }

    @Test
    void orderStatusChangesRequireStaffOrAdminAnnotation() throws Exception {
        mvc.perform(put("/api/v1/orders/5/status")
                        .header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"CONFIRMED\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));
        verify(orderService, never()).transition(anyString(), anyLong(), any(), any());

        mvc.perform(put("/api/v1/orders/5/status")
                        .header("Authorization", "Bearer staff")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"CONFIRMED\"}"))
                .andExpect(status().isOk());
        verify(orderService).transition(eq("user_staff"), eq(5L), any(), isNull());

        mvc.perform(put("/api/v1/orders/5/status")
                        .header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"CONFIRMED\"}"))
                .andExpect(status().isOk());
        verify(orderService).transition(eq("user_admin"), eq(5L), any(), isNull());
    }

    @Test
    void paymentInitiationIsCustomerOnly() throws Exception {
        when(paymentService.createAttempt(eq("user_customer"), eq(5L),
                any(CreatePaymentRequest.class), anyString()))
                .thenReturn(new PaymentAttemptResponse(15L, "txn-15", Provider.COD, "PENDING", null));
        mvc.perform(post("/api/v1/orders/5/payments")
                        .header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"COD\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.paymentId").value(15))
                .andExpect(jsonPath("$.data.provider").value("COD"));
        verify(paymentService).createAttempt(eq("user_customer"), eq(5L),
                any(CreatePaymentRequest.class), anyString());

        mvc.perform(post("/api/v1/orders/5/payments")
                        .header("Authorization", "Bearer staff")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"COD\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));
    }

    @Test
    void vnpayIpnIsPublicButDelegatesToSignatureVerification() throws Exception {
        when(paymentService.processVnPayIpn(anyMap())).thenReturn(new VnPayIpnResponse("97", "Invalid signature"));
        mvc.perform(get("/api/v1/payments/vnpay/ipn?vnp_SecureHash=invalid"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.RspCode").value("97"));
        verify(paymentService).processVnPayIpn(anyMap());
    }

    @Test
    void vnpayReturnRedirectsToConfiguredFrontendAfterVerification() throws Exception {
        when(paymentService.inspectVnPayReturn(anyMap())).thenReturn(new PaymentReturnInfo(5L, "UNPAID"));
        mvc.perform(get("/api/v1/payments/vnpay/return?vnp_TxnRef=txn-5&vnp_ResponseCode=00"))
                .andExpect(status().isSeeOther())
                .andExpect(header().string("Location",
                        "https://shop.example.test/payment/result?orderId=5&paymentStatus=UNPAID&gatewayResponseCode=00"));
        verify(paymentService).inspectVnPayReturn(anyMap());
    }

    @Test
    void mockResultEndpointIsCustomerOnly() throws Exception {
        mvc.perform(post("/api/v1/payments/15/mock-result")
                        .header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"result\":\"SUCCESS\"}"))
                .andExpect(status().isOk());
        verify(paymentService).completeMockAttempt("user_customer", 15L, Result.SUCCESS);

        mvc.perform(post("/api/v1/payments/15/mock-result")
                        .header("Authorization", "Bearer staff")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"result\":\"SUCCESS\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));
    }

    @Test
    void customerCanCancelOrder() throws Exception {
        mvc.perform(post("/api/v1/orders/5/cancel")
                        .header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Changed my mind\"}"))
                .andExpect(status().isOk());
        verify(orderService).cancelCustomerOrder("user_customer", 5L, "Changed my mind");
    }

    @Test
    void staffAndAdminCannotCancelOrderThroughCustomerEndpoint() throws Exception {
        expectCancelForbidden("staff");
        expectCancelForbidden("admin");
        verify(orderService, never()).cancelCustomerOrder(anyString(), anyLong(), anyString());
    }

    private void expectCancelForbidden(String token) throws Exception {
        mvc.perform(post("/api/v1/orders/5/cancel")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Not allowed\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));
    }

    @Test
    void malformedOrderIdGetsValidationError() throws Exception {
        mvc.perform(get("/api/v1/orders/not-a-number").header("Authorization", "Bearer customer"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }

    @Test
    void lockedAccountIsRefusedEvenAsAdmin() throws Exception {
        expect("locked", "/api/v1/probe/admin-capability", 403, "AUTH_ACCOUNT_LOCKED");
    }

    @Test
    void unsyncedUserGets503WithRetryHint() throws Exception {
        mvc.perform(get("/api/v1/users/me").header("Authorization", "Bearer fresh"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error.code").value("AUTH_USER_NOT_SYNCED"))
                .andExpect(jsonPath("$.error.metadata.retryAfterMs").value(1000));
    }

    @Test
    void guestCatalogReadsAreNotBlocked() throws Exception {
        // no controller yet -> 404 proves security let the request through (would be 401 otherwise)
        mvc.perform(get("/api/v1/products/some-slug"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("SYS_NOT_FOUND"));
    }

    @Test
    void webhookWithValidSvixSignatureSyncsUserWithoutJwt() throws Exception {
        String body = """
                {"type":"user.created","data":{"id":"user_new","first_name":"An","last_name":"Nguyen",
                 "primary_email_address_id":"e1","email_addresses":[{"id":"e1","email_address":"an@example.com"}]}}""";
        when(accounts.upsert(any(ClerkUser.class))).thenReturn(new UserAccountService.SyncResult(
                "user_new", 7L, UserAccountService.SyncAction.CREATED, User.Role.CUSTOMER, User.Status.ACTIVE));

        String ts = String.valueOf(Instant.now().getEpochSecond());
        mvc.perform(post("/api/v1/webhooks/clerk").contentType(MediaType.APPLICATION_JSON).content(body)
                        .header("svix-id", "msg_1").header("svix-timestamp", ts)
                        .header("svix-signature", svixSign("msg_1", ts, body)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.action").value("CREATED"))
                .andExpect(jsonPath("$.data.internalUserId").value(7));
    }

    @Test
    void webhookWithBadSignatureIsRejected() throws Exception {
        String ts = String.valueOf(Instant.now().getEpochSecond());
        mvc.perform(post("/api/v1/webhooks/clerk").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"user.created\",\"data\":{\"id\":\"user_x\"}}")
                        .header("svix-id", "msg_1").header("svix-timestamp", ts)
                        .header("svix-signature", "v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("WEBHOOK_INVALID_SIGNATURE"));
        verify(accounts, never()).upsert(any());
    }

    private void expect(String token, String path, int status, String code) throws Exception {
        var result = mvc.perform(get(path).header("Authorization", "Bearer " + token))
                .andExpect(status().is(status));
        if (code != null) {
            result.andExpect(jsonPath("$.error.code").value(code));
        }
    }

    private static Jwt jwt(String sub) {
        return Jwt.withTokenValue("t").header("alg", "RS256").subject(sub)
                .issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build();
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

    private static String svixSign(String id, String ts, String body) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(Base64.getDecoder().decode(WEBHOOK_SECRET.substring(6)), "HmacSHA256"));
        return "v1," + Base64.getEncoder().encodeToString(
                mac.doFinal((id + "." + ts + "." + body).getBytes(StandardCharsets.UTF_8)));
    }
}
