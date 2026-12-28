package vn.soopishop.review;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.GlobalExceptionHandler;
import vn.soopishop.common.PageMeta;
import vn.soopishop.common.TraceIdFilter;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.review.ReviewDtos.AdminReviewItem;
import vn.soopishop.review.ReviewDtos.AdminReviewList;
import vn.soopishop.review.ReviewDtos.EligibleOrderItem;
import vn.soopishop.review.ReviewDtos.ReviewEligibilityResponse;
import vn.soopishop.review.ReviewDtos.ReviewResponse;
import vn.soopishop.security.ClerkJwtAuthenticationConverter;
import vn.soopishop.security.SecurityErrorHandler;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.verify.DatabaseVerifier;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest({ReviewController.class, AdminReviewController.class})
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, TraceIdFilter.class})
class ReviewControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean ReviewService reviews;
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
        locked.setRole(User.Role.CUSTOMER);
        locked.setStatus(User.Status.LOCKED);
        when(decoder.decode("locked")).thenReturn(Jwt.withTokenValue("locked").header("alg", "RS256")
                .subject("user_locked").issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
        when(accounts.loadOrProvision("user_locked")).thenReturn(locked);

        User lockedAdmin = new User();
        lockedAdmin.setId(98L);
        lockedAdmin.setRole(User.Role.ADMIN);
        lockedAdmin.setStatus(User.Status.LOCKED);
        when(decoder.decode("locked_admin")).thenReturn(Jwt.withTokenValue("locked_admin").header("alg", "RS256")
                .subject("user_locked_admin").issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
        when(accounts.loadOrProvision("user_locked_admin")).thenReturn(lockedAdmin);
    }

    @Test
    void eligibilityRequiresActiveCustomer() throws Exception {
        mvc.perform(get("/api/v1/products/10/reviews/eligibility"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTH_UNAUTHORIZED"));

        mvc.perform(get("/api/v1/products/10/reviews/eligibility").header("Authorization", "Bearer staff"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));

        mvc.perform(get("/api/v1/products/10/reviews/eligibility").header("Authorization", "Bearer admin"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));

        mvc.perform(get("/api/v1/products/10/reviews/eligibility").header("Authorization", "Bearer locked"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_ACCOUNT_LOCKED"));

        when(reviews.eligibility("user_customer", 10L)).thenReturn(new ReviewEligibilityResponse(
                10L, true, false, List.of(new EligibleOrderItem(50L, "SOOPI-2026-0001", OffsetDateTime.now()))));

        mvc.perform(get("/api/v1/products/10/reviews/eligibility").header("Authorization", "Bearer customer"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.canReview").value(true))
                .andExpect(jsonPath("$.data.eligibleOrders[0].orderCode").value("SOOPI-2026-0001"));
    }

    @Test
    void createReviewEnforcesRbacValidationAndDomainErrors() throws Exception {
        String validBody = """
                {"orderId":50,"rating":5,"comment":"CPU mát và rất mạnh"}
                """;

        mvc.perform(post("/api/v1/products/10/reviews").contentType(MediaType.APPLICATION_JSON).content(validBody))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTH_UNAUTHORIZED"));

        mvc.perform(post("/api/v1/products/10/reviews").header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON).content(validBody))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));

        mvc.perform(post("/api/v1/products/10/reviews").header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"orderId\":50,\"rating\":6}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        OffsetDateTime now = OffsetDateTime.now();
        when(reviews.createReview(eq("user_customer"), eq(10L), any())).thenReturn(new ReviewResponse(
                1L, 10L, 50L, "Khách hàng", 5, "CPU mát và rất mạnh", true, true,
                new BigDecimal("5.00"), 1, now, now));

        mvc.perform(post("/api/v1/products/10/reviews").header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON).content(validBody))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.isVerifiedPurchase").value(true))
                .andExpect(jsonPath("$.data.productAvgRating").value(5.00));

        when(reviews.createReview(eq("user_customer"), eq(11L), any()))
                .thenThrow(new BusinessException(ErrorCode.REV_NOT_VERIFIED_PURCHASE));
        mvc.perform(post("/api/v1/products/11/reviews").header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON).content(validBody))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("REV_NOT_VERIFIED_PURCHASE"));

        when(reviews.createReview(eq("user_customer"), eq(12L), any()))
                .thenThrow(new BusinessException(ErrorCode.REV_ALREADY_REVIEWED));
        mvc.perform(post("/api/v1/products/12/reviews").header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON).content(validBody))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("REV_ALREADY_REVIEWED"));
    }

    @Test
    void adminEndpointsRequireAdminRoleOnly() throws Exception {
        mvc.perform(get("/api/v1/admin/reviews"))
                .andExpect(status().isUnauthorized());

        mvc.perform(get("/api/v1/admin/reviews").header("Authorization", "Bearer customer"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));

        mvc.perform(get("/api/v1/admin/reviews").header("Authorization", "Bearer staff"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));

        mvc.perform(patch("/api/v1/admin/reviews/1/visibility").header("Authorization", "Bearer staff")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"isVisible\":false}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));

        OffsetDateTime now = OffsetDateTime.now();
        AdminReviewItem item = new AdminReviewItem(
                1L, 10L, "AMD Ryzen 7 7800X3D", "ryzen-7800x3d", new BigDecimal("5.00"), 1,
                50L, "SOOPI-2026-0001", 3L, "Nguyễn Văn A", "a@soopi.vn",
                5, "Rất tốt", true, true, now, now);

        when(reviews.listAdminReviews("user_admin", true, 5, null, null, null, null, null, 0, 20))
                .thenReturn(new ReviewService.AdminReviewResult(
                        new AdminReviewList(List.of(item)), PageMeta.of(0, 20, 1, "createdAt,desc")));

        mvc.perform(get("/api/v1/admin/reviews?visible=true&rating=5").header("Authorization", "Bearer admin"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].productName").value("AMD Ryzen 7 7800X3D"))
                .andExpect(jsonPath("$.meta.totalElements").value(1));

        when(reviews.listAdminReviews("user_admin", null, null, null, null,
                LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 10), "rating,desc", 0, 20))
                .thenReturn(new ReviewService.AdminReviewResult(
                        new AdminReviewList(List.of(item)), PageMeta.of(0, 20, 1, "rating,desc")));

        mvc.perform(get("/api/v1/admin/reviews?fromDate=2026-12-01&toDate=2026-12-10&sort=rating,desc")
                        .header("Authorization", "Bearer admin"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.meta.sort").value("rating,desc"));

        when(reviews.listAdminReviews("user_admin", null, null, null, null, null, null, "invalid,desc", 0, 20))
                .thenThrow(new BusinessException(ErrorCode.VALIDATION_ERROR, "Tham số sắp xếp đánh giá không hợp lệ", null));

        mvc.perform(get("/api/v1/admin/reviews?sort=invalid,desc").header("Authorization", "Bearer admin"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        mvc.perform(get("/api/v1/admin/reviews?fromDate=not-a-date").header("Authorization", "Bearer admin"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        AdminReviewItem hidden = new AdminReviewItem(
                1L, 10L, "AMD Ryzen 7 7800X3D", "ryzen-7800x3d", new BigDecimal("0.00"), 0,
                50L, "SOOPI-2026-0001", 3L, "Nguyễn Văn A", "a@soopi.vn",
                5, "Rất tốt", true, false, now, now);
        when(reviews.updateVisibility("user_admin", 1L, false)).thenReturn(hidden);

        mvc.perform(patch("/api/v1/admin/reviews/1/visibility").header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"isVisible\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.isVisible").value(false))
                .andExpect(jsonPath("$.data.productReviewCount").value(0));
    }

    @Test
    void lockedAdminWithInvalidSortReceivesAccountLockedNotValidationError() throws Exception {
        mvc.perform(get("/api/v1/admin/reviews?sort=invalid,desc").header("Authorization", "Bearer locked_admin"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_ACCOUNT_LOCKED"));
        verify(reviews, never()).listAdminReviews(
                eq("user_locked_admin"), any(), any(), any(), any(), any(), any(), any(), anyInt(), anyInt());

        when(reviews.listAdminReviews("user_admin", null, null, null, null, null, null, "bad,sort", 0, 20))
                .thenThrow(new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED));

        mvc.perform(get("/api/v1/admin/reviews?sort=bad,sort").header("Authorization", "Bearer admin"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_ACCOUNT_LOCKED"));
    }
}
