package vn.soopishop.dashboard;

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
import vn.soopishop.dashboard.DashboardDtos.*;
import vn.soopishop.security.ClerkJwtAuthenticationConverter;
import vn.soopishop.security.SecurityErrorHandler;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.verify.DatabaseVerifier;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(DashboardController.class)
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, TraceIdFilter.class})
class DashboardControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean DashboardService dashboard;
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean DatabaseVerifier verifier;

    @BeforeEach
    void setup() {
        for (User.Role role : User.Role.values()) {
            User user = new User();
            user.setId(role.ordinal() + 1L);
            user.setRole(role);
            user.setStatus(User.Status.ACTIVE);
            String token = role.name().toLowerCase();
            when(decoder.decode(token)).thenReturn(Jwt.withTokenValue(token).header("alg", "RS256")
                    .subject("user_" + token).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
            when(accounts.loadOrProvision("user_" + token)).thenReturn(user);
        }
        User locked = new User();
        locked.setId(99L);
        locked.setRole(User.Role.ADMIN);
        locked.setStatus(User.Status.LOCKED);
        when(decoder.decode("locked")).thenReturn(Jwt.withTokenValue("locked").header("alg", "RS256")
                .subject("user_locked").issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
        when(accounts.loadOrProvision("user_locked")).thenReturn(locked);
    }

    private static DashboardSummary sampleSummary(boolean readOnly) {
        return new DashboardSummary(
                new BigDecimal("19780000.00"), 2, 5, new BigDecimal("9890000.00"),
                List.of(
                        new StatusCount("PENDING", 1),
                        new StatusCount("CONFIRMED", 1),
                        new StatusCount("PROCESSING", 0),
                        new StatusCount("SHIPPING", 0),
                        new StatusCount("COMPLETED", 2),
                        new StatusCount("CANCELLED", 1)),
                List.of(new DailyRevenuePoint(LocalDate.of(2026, 12, 5), new BigDecimal("19780000.00"), 2)),
                List.of(new TopSellingItem(10, 100, "AMD Ryzen 7 7800X3D", "Box", "AMD-7800X3D", 2, new BigDecimal("19780000.00"), 3)),
                1,
                List.of(new LowStockVariant(100, 10, "AMD Ryzen 7 7800X3D", "Box", "AMD-7800X3D", 3, 5, new BigDecimal("9890000.00"))),
                new FilterRange(LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 6), 5, 10),
                readOnly);
    }

    @Test
    void guestCustomerAndLockedAdminAreBlocked() throws Exception {
        mvc.perform(get("/api/v1/staff/dashboard/summary"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTH_UNAUTHORIZED"));

        mvc.perform(get("/api/v1/staff/dashboard/summary").header("Authorization", "Bearer customer"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));

        mvc.perform(get("/api/v1/staff/dashboard/summary").header("Authorization", "Bearer locked"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_ACCOUNT_LOCKED"));

        verifyNoInteractions(dashboard);
    }

    @Test
    void staffAndAdminCanReadSummaryWithFilters() throws Exception {
        LocalDate from = LocalDate.of(2026, 12, 1);
        LocalDate to = LocalDate.of(2026, 12, 6);
        when(dashboard.summary("user_staff", from, to, 5, 10)).thenReturn(sampleSummary(true));
        when(dashboard.summary("user_admin", null, null, null, null)).thenReturn(sampleSummary(false));

        mvc.perform(get("/api/v1/staff/dashboard/summary")
                        .header("Authorization", "Bearer staff")
                        .param("from", "2026-12-01").param("to", "2026-12-06")
                        .param("topLimit", "5").param("lowStockLimit", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.totalRevenue").value(19780000))
                .andExpect(jsonPath("$.data.readOnly").value(true))
                .andExpect(jsonPath("$.data.ordersByStatus.length()").value(6))
                .andExpect(jsonPath("$.data.lowStockVariants[0].sku").value("AMD-7800X3D"));

        mvc.perform(get("/api/v1/staff/dashboard/summary")
                        .header("Authorization", "Bearer admin"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.readOnly").value(false));
    }

    @Test
    void invalidDateFormatAndValidationErrorReturn400AndWritesReturn405() throws Exception {
        mvc.perform(get("/api/v1/staff/dashboard/summary")
                        .header("Authorization", "Bearer admin")
                        .param("from", "not-a-date"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        when(dashboard.summary("user_admin", LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 1), null, null))
                .thenThrow(new BusinessException(ErrorCode.VALIDATION_ERROR, "Ngày bắt đầu không được lớn hơn ngày kết thúc", Map.of("field", "from")));

        mvc.perform(get("/api/v1/staff/dashboard/summary")
                        .header("Authorization", "Bearer admin")
                        .param("from", "2026-12-10").param("to", "2026-12-01"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.metadata.field").value("from"));

        mvc.perform(post("/api/v1/staff/dashboard/summary").header("Authorization", "Bearer admin"))
                .andExpect(status().isMethodNotAllowed());
    }
}
