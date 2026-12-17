package vn.soopishop.payment;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.GlobalExceptionHandler;
import vn.soopishop.common.TraceIdFilter;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.payment.PaymentDtos.PaymentAttemptResponse;
import vn.soopishop.payment.PaymentDtos.PaymentReturnInfo;
import vn.soopishop.payment.PaymentDtos.Provider;
import vn.soopishop.payment.PaymentDtos.Result;
import vn.soopishop.payment.PaymentDtos.VnPayIpnResponse;
import vn.soopishop.security.ClerkJwtAuthenticationConverter;
import vn.soopishop.security.SecurityErrorHandler;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.verify.DatabaseVerifier;

import java.time.Instant;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest({PaymentController.class, MockPaymentController.class})
@ActiveProfiles("dev")
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, TraceIdFilter.class})
class PaymentControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean PaymentService payments;
    @MockitoBean PaymentProperties properties;
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean DatabaseVerifier verifier;

    @BeforeEach
    void setup() {
        User customer = new User();
        customer.setId(2L);
        customer.setRole(User.Role.CUSTOMER);
        customer.setStatus(User.Status.ACTIVE);
        when(decoder.decode("customer")).thenReturn(Jwt.withTokenValue("customer").header("alg", "RS256")
                .subject("user_customer").issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
        when(accounts.loadOrProvision("user_customer")).thenReturn(customer);
        when(properties.frontendResultUrl()).thenReturn("http://localhost:5173/payment/result");
    }

    @Test
    void guestAndNonCustomerCannotCreateOrCompletePayments() throws Exception {
        mvc.perform(post("/api/v1/orders/10/payments")
                        .contentType("application/json")
                        .content("{\"provider\":\"VNPAY_SANDBOX\"}"))
                .andExpect(status().isUnauthorized());

        for (User.Role role : List.of(User.Role.STAFF, User.Role.ADMIN)) {
            String subject = "user_" + role.name();
            User actor = new User();
            actor.setId(3L);
            actor.setRole(role);
            actor.setStatus(User.Status.ACTIVE);
            when(decoder.decode(subject)).thenReturn(Jwt.withTokenValue(subject).header("alg", "RS256")
                    .subject(subject).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
            when(accounts.loadOrProvision(subject)).thenReturn(actor);

            mvc.perform(post("/api/v1/orders/10/payments")
                            .header("Authorization", "Bearer " + subject)
                            .contentType("application/json")
                            .content("{\"provider\":\"VNPAY_SANDBOX\"}"))
                    .andExpect(status().isForbidden());
            mvc.perform(post("/api/v1/payments/7/mock-result")
                            .header("Authorization", "Bearer " + subject)
                            .contentType("application/json")
                            .content("{\"result\":\"SUCCESS\"}"))
                    .andExpect(status().isForbidden());
        }
        verifyNoInteractions(payments);
    }

    @Test
    void customerCreatesAttemptAndCompletesMockResult() throws Exception {
        when(payments.createAttempt(eq("user_customer"), eq(10L), any(), any()))
                .thenReturn(new PaymentAttemptResponse(5L, "txn-5", Provider.MOCK_GATEWAY, "PENDING", null));

        mvc.perform(post("/api/v1/orders/10/payments")
                        .header("Authorization", "Bearer customer")
                        .contentType("application/json")
                        .content("{\"provider\":\"VNPAY_SANDBOX\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.provider").value("MOCK_GATEWAY"))
                .andExpect(jsonPath("$.data.paymentId").value(5));

        mvc.perform(post("/api/v1/payments/5/mock-result")
                        .header("Authorization", "Bearer customer")
                        .contentType("application/json")
                        .content("{\"result\":\"SUCCESS\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));
        verify(payments).completeMockAttempt("user_customer", 5L, Result.SUCCESS);
    }

    @Test
    void vnpayIpnAndReturnArePublicAndRedirectWithOrderStatus() throws Exception {
        when(payments.processVnPayIpn(anyMap())).thenReturn(new VnPayIpnResponse("00", "Success"));
        mvc.perform(get("/api/v1/payments/vnpay/ipn")
                        .param("vnp_TxnRef", "txn-1")
                        .param("vnp_ResponseCode", "00"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.RspCode").value("00"))
                .andExpect(jsonPath("$.Message").value("Success"));

        when(payments.inspectVnPayReturn(anyMap())).thenReturn(new PaymentReturnInfo(10L, "PAID"));
        mvc.perform(get("/api/v1/payments/vnpay/return")
                        .param("vnp_TxnRef", "txn-1")
                        .param("vnp_ResponseCode", "00"))
                .andExpect(status().isSeeOther())
                .andExpect(header().string("Location",
                        "http://localhost:5173/payment/result?orderId=10&paymentStatus=PAID&gatewayResponseCode=00"));
    }

    @Test
    void vnpayReturnWithInvalidSignatureReturns401() throws Exception {
        when(payments.inspectVnPayReturn(anyMap()))
                .thenThrow(new BusinessException(ErrorCode.PAYMENT_INVALID_SIGNATURE));
        mvc.perform(get("/api/v1/payments/vnpay/return")
                        .param("vnp_TxnRef", "txn-1")
                        .param("vnp_ResponseCode", "00"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("PAYMENT_INVALID_SIGNATURE"));
    }
}
