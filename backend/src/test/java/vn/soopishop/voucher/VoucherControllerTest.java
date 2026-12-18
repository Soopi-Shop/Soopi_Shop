package vn.soopishop.voucher;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.GlobalExceptionHandler;
import vn.soopishop.common.TraceIdFilter;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.security.ClerkJwtAuthenticationConverter;
import vn.soopishop.security.SecurityErrorHandler;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.verify.DatabaseVerifier;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static vn.soopishop.voucher.VoucherDtos.*;

@WebMvcTest(VoucherController.class)
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, VoucherExceptionHandler.class, TraceIdFilter.class})
class VoucherControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean VoucherService vouchers;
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
    }

    @Test
    void guestCanListActivePromotionalVouchers() throws Exception {
        when(vouchers.listPublicActive()).thenReturn(List.of(
                new PublicVoucherView("SOOPI10", "Giảm 10% tối đa 500K", DiscountType.PERCENT,
                        new BigDecimal("10"), new BigDecimal("500000"), new BigDecimal("2000000"),
                        null, null,
                        java.time.OffsetDateTime.parse("2026-12-01T00:00:00Z"),
                        java.time.OffsetDateTime.parse("2026-12-31T23:59:59Z"))
        ));

        mvc.perform(get("/api/v1/vouchers/active"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data[0].code").value("SOOPI10"))
                .andExpect(jsonPath("$.data[0].usageLimit").doesNotExist());
        verifyNoInteractions(decoder);
    }

    @Test
    void guestCannotApplyVoucher() throws Exception {
        mvc.perform(post("/api/v1/cart/apply-voucher")
                        .contentType("application/json")
                        .content("{\"voucherCode\":\"SOOPI10\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.success").value(false));
        verifyNoInteractions(vouchers);
    }

    @Test
    void staffAndAdminCannotApplyVoucher() throws Exception {
        for (User.Role role : List.of(User.Role.STAFF, User.Role.ADMIN)) {
            String subject = "user_" + role.name();
            User actor = new User();
            actor.setId(3L);
            actor.setRole(role);
            actor.setStatus(User.Status.ACTIVE);
            when(decoder.decode(subject)).thenReturn(Jwt.withTokenValue(subject).header("alg", "RS256")
                    .subject(subject).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
            when(accounts.loadOrProvision(subject)).thenReturn(actor);
            mvc.perform(post("/api/v1/cart/apply-voucher").header("Authorization", "Bearer " + subject)
                            .contentType("application/json").content("{\"voucherCode\":\"SOOPI10\"}"))
                    .andExpect(status().isForbidden());
        }
        verifyNoInteractions(vouchers);
    }

    @Test
    void authenticatedCustomerCanApplyVoucherAndReceivesMinimalDto() throws Exception {
        when(vouchers.apply(eq("user_customer"), any())).thenReturn(
                new ApplyVoucherResponse(new AppliedVoucher(1L, "SOOPI10", "Giảm 10%", DiscountType.PERCENT, new BigDecimal("10"), null),
                        new BigDecimal("3000000"), new BigDecimal("300000"), BigDecimal.ZERO, new BigDecimal("2700000"))
        );

        mvc.perform(post("/api/v1/cart/apply-voucher")
                        .header("Authorization", "Bearer customer")
                        .contentType("application/json")
                        .content("{\"voucherCode\":\"SOOPI10\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.voucher.code").value("SOOPI10"))
                .andExpect(jsonPath("$.data.voucher.discountValue").value(10))
                .andExpect(jsonPath("$.data.subtotalAmount").value(3000000))
                .andExpect(jsonPath("$.data.voucherDiscount").value(300000))
                .andExpect(jsonPath("$.data.shippingFee").value(0))
                .andExpect(jsonPath("$.data.finalTotal").value(2700000))
                .andExpect(jsonPath("$.data.usageLimit").doesNotExist())
                .andExpect(jsonPath("$.data.usedCount").doesNotExist());
    }

    @Test
    void businessRuleFailureUsesSharedErrorEnvelope() throws Exception {
        when(vouchers.apply(eq("user_customer"), any()))
                .thenThrow(new BusinessException(ErrorCode.VOUCHER_EXPIRED));

        mvc.perform(post("/api/v1/cart/apply-voucher")
                        .header("Authorization", "Bearer customer")
                        .contentType("application/json")
                        .content("{\"voucherCode\":\"EXPIRED50\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("VOUCHER_EXPIRED"))
                .andExpect(jsonPath("$.traceId").isNotEmpty());
    }
}
