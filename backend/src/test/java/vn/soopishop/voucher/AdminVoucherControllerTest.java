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
import java.time.OffsetDateTime;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static vn.soopishop.voucher.VoucherDtos.*;

@WebMvcTest(AdminVoucherController.class)
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, VoucherExceptionHandler.class, TraceIdFilter.class})
class AdminVoucherControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean VoucherService vouchers;
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean DatabaseVerifier verifier;

    private static final String VALID_BODY = """
            {
              "code": "SOOPI10",
              "name": "Giảm 10%",
              "discountType": "PERCENT",
              "discountValue": 10,
              "maxDiscountAmount": 500000,
              "minOrderValue": 1000000,
              "usageLimit": 50,
              "perUserLimit": 1,
              "applicableCategoryId": null,
              "startAt": "2026-12-01T00:00:00Z",
              "endAt": "2026-12-31T23:59:59Z",
              "active": true
            }
            """;

    @BeforeEach
    void setup() {
        for (User.Role role : User.Role.values()) {
            User user = new User();
            user.setId(1L);
            user.setRole(role);
            user.setStatus(User.Status.ACTIVE);
            String token = role.name().toLowerCase();
            when(decoder.decode(token)).thenReturn(Jwt.withTokenValue(token).header("alg", "RS256")
                    .subject("user_" + token).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
            when(accounts.loadOrProvision("user_" + token)).thenReturn(user);
        }
    }

    @Test
    void guestCustomerAndStaffCannotUseAdminVoucherEndpoints() throws Exception {
        for (String token : List.of("", "customer", "staff")) {
            var requests = List.of(
                    get("/api/v1/admin/vouchers"),
                    post("/api/v1/admin/vouchers").contentType("application/json").content(VALID_BODY),
                    put("/api/v1/admin/vouchers/1").contentType("application/json").content(VALID_BODY),
                    patch("/api/v1/admin/vouchers/1/status").contentType("application/json").content("{\"active\":false}")
            );
            for (var request : requests) {
                if (!token.isEmpty()) request.header("Authorization", "Bearer " + token);
                mvc.perform(request)
                        .andExpect(status().is(token.isEmpty() ? 401 : 403))
                        .andExpect(jsonPath("$.success").value(false));
            }
        }
        verifyNoInteractions(vouchers);
    }

    @Test
    void adminCanListCreateUpdateAndToggleVoucherStatus() throws Exception {
        OffsetDateTime now = OffsetDateTime.parse("2026-12-06T00:00:00Z");
        VoucherAdminView view = new VoucherAdminView(
                1L, "SOOPI10", "Giảm 10%", DiscountType.PERCENT,
                new BigDecimal("10"), new BigDecimal("500000"), new BigDecimal("1000000"),
                50, 0, 1, null, null, now, now.plusDays(10), true, now
        );
        when(vouchers.list("", true, null, 0, 20)).thenReturn(new VoucherPage(List.of(view), 0, 20, 1, 1));
        when(vouchers.list("", null, DiscountType.PERCENT, 0, 20)).thenReturn(new VoucherPage(List.of(view), 0, 20, 1, 1));
        when(vouchers.create(any())).thenReturn(view);
        when(vouchers.update(eq(1L), any())).thenReturn(view);
        when(vouchers.updateStatus(1L, false)).thenReturn(view);

        mvc.perform(get("/api/v1/admin/vouchers").header("Authorization", "Bearer admin").param("active", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].code").value("SOOPI10"))
                .andExpect(jsonPath("$.meta.totalElements").value(1));

        mvc.perform(get("/api/v1/admin/vouchers").header("Authorization", "Bearer admin").param("discountType", "PERCENT"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].discountType").value("PERCENT"));

        mvc.perform(get("/api/v1/admin/vouchers").header("Authorization", "Bearer admin").param("discountType", "INVALID"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        mvc.perform(post("/api/v1/admin/vouchers").header("Authorization", "Bearer admin")
                        .contentType("application/json").content(VALID_BODY))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.code").value("SOOPI10"));

        mvc.perform(put("/api/v1/admin/vouchers/1").header("Authorization", "Bearer admin")
                        .contentType("application/json").content(VALID_BODY))
                .andExpect(status().isOk());

        mvc.perform(patch("/api/v1/admin/vouchers/1/status").header("Authorization", "Bearer admin")
                        .contentType("application/json").content("{\"active\":false}"))
                .andExpect(status().isOk());
    }

    @Test
    void invalidInputAndDuplicateCodeReturnSharedErrorEnvelope() throws Exception {
        mvc.perform(post("/api/v1/admin/vouchers").header("Authorization", "Bearer admin")
                        .contentType("application/json").content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        when(vouchers.create(any())).thenThrow(new BusinessException(ErrorCode.VOUCHER_CODE_ALREADY_EXISTS));
        mvc.perform(post("/api/v1/admin/vouchers").header("Authorization", "Bearer admin")
                        .contentType("application/json").content(VALID_BODY))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("VOUCHER_CODE_ALREADY_EXISTS"))
                .andExpect(jsonPath("$.traceId").isNotEmpty());
    }
}
