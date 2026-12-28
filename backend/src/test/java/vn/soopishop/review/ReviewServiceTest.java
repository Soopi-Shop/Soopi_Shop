package vn.soopishop.review;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.review.ReviewDtos.CreateReviewRequest;
import vn.soopishop.review.ReviewDtos.ReviewResponse;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ReviewServiceTest {

    ReviewRepository repo;
    UserAccountService accounts;
    ReviewService service;

    @BeforeEach
    void setup() {
        repo = mock(ReviewRepository.class);
        accounts = mock(UserAccountService.class);
        service = new ReviewService(repo, accounts);

        User customer = user(10L, "Nguyễn Văn A", User.Role.CUSTOMER, User.Status.ACTIVE);
        User admin = user(1L, "Admin", User.Role.ADMIN, User.Status.ACTIVE);
        User staff = user(2L, "Staff", User.Role.STAFF, User.Status.ACTIVE);
        User locked = user(3L, "Locked", User.Role.CUSTOMER, User.Status.LOCKED);
        User lockedAdmin = user(4L, "Locked Admin", User.Role.ADMIN, User.Status.LOCKED);

        when(accounts.loadOrProvision("clerk_cust")).thenReturn(customer);
        when(accounts.loadOrProvision("clerk_admin")).thenReturn(admin);
        when(accounts.loadOrProvision("clerk_staff")).thenReturn(staff);
        when(accounts.loadOrProvision("clerk_locked")).thenReturn(locked);
        when(accounts.loadOrProvision("clerk_locked_admin")).thenReturn(lockedAdmin);
    }

    @Test
    void createReviewTrimsBlankCommentAndReturnsUpdatedStats() {
        OffsetDateTime now = OffsetDateTime.now();
        when(repo.lockProduct(100L)).thenReturn(Optional.of(new ReviewRepository.ProductRef(100L, "ACTIVE")));
        when(repo.hasCompletedOrderWithProduct(10L, 50L, 100L)).thenReturn(true);
        when(repo.existsReview(10L, 100L, 50L)).thenReturn(false);
        when(repo.insertReview(10L, 100L, 50L, 5, null)).thenReturn(new ReviewRepository.InsertedReview(7L, now, now));
        when(repo.recalculateProductRating(100L)).thenReturn(new ReviewRepository.RatingStats(new BigDecimal("4.80"), 5));

        ReviewResponse res = service.createReview("clerk_cust", 100L, new CreateReviewRequest(50L, 5, "   "));

        assertEquals(7L, res.id());
        assertNull(res.comment());
        assertTrue(res.isVerifiedPurchase());
        assertTrue(res.isVisible());
        assertEquals(new BigDecimal("4.80"), res.productAvgRating());
        assertEquals(5, res.productReviewCount());
    }

    @Test
    void createReviewRejectsInactiveOrMissingProduct() {
        when(repo.lockProduct(100L)).thenReturn(Optional.of(new ReviewRepository.ProductRef(100L, "INACTIVE")));

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.createReview("clerk_cust", 100L, new CreateReviewRequest(50L, 5, "Tốt")));
        assertEquals(ErrorCode.CATALOG_NOT_FOUND, ex.code());
    }

    @Test
    void createReviewRejectsUnverifiedPurchase() {
        when(repo.lockProduct(100L)).thenReturn(Optional.of(new ReviewRepository.ProductRef(100L, "ACTIVE")));
        when(repo.hasCompletedOrderWithProduct(10L, 50L, 100L)).thenReturn(false);

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.createReview("clerk_cust", 100L, new CreateReviewRequest(50L, 4, "Chưa mua")));
        assertEquals(ErrorCode.REV_NOT_VERIFIED_PURCHASE, ex.code());
    }

    @Test
    void createReviewMapsDuplicateConstraintToAlreadyReviewed() {
        when(repo.lockProduct(100L)).thenReturn(Optional.of(new ReviewRepository.ProductRef(100L, "ACTIVE")));
        when(repo.hasCompletedOrderWithProduct(10L, 50L, 100L)).thenReturn(true);
        when(repo.existsReview(10L, 100L, 50L)).thenReturn(false);
        when(repo.insertReview(anyLong(), anyLong(), anyLong(), anyInt(), any()))
                .thenThrow(new DataIntegrityViolationException("duplicate key violates uq_reviews_user_product_order"));

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.createReview("clerk_cust", 100L, new CreateReviewRequest(50L, 5, "Trùng")));
        assertEquals(ErrorCode.REV_ALREADY_REVIEWED, ex.code());
    }

    @Test
    void createReviewRejectsOutOfRangeRatingAndLockedOrNonCustomer() {
        BusinessException badRating = assertThrows(BusinessException.class,
                () -> service.createReview("clerk_cust", 100L, new CreateReviewRequest(50L, 6, "Quá 5")));
        assertEquals(ErrorCode.VALIDATION_ERROR, badRating.code());

        BusinessException lockedEx = assertThrows(BusinessException.class,
                () -> service.createReview("clerk_locked", 100L, new CreateReviewRequest(50L, 5, "Ok")));
        assertEquals(ErrorCode.AUTH_ACCOUNT_LOCKED, lockedEx.code());

        BusinessException adminEx = assertThrows(BusinessException.class,
                () -> service.createReview("clerk_admin", 100L, new CreateReviewRequest(50L, 5, "Ok")));
        assertEquals(ErrorCode.AUTH_FORBIDDEN, adminEx.code());
    }

    @Test
    void adminListAndModerationValidateInputsAndRole() {
        BusinessException staffEx = assertThrows(BusinessException.class,
                () -> service.listAdminReviews("clerk_staff", null, null, null, null, null, null, null, 0, 20));
        assertEquals(ErrorCode.AUTH_FORBIDDEN, staffEx.code());

        BusinessException badFilter = assertThrows(BusinessException.class,
                () -> service.listAdminReviews("clerk_admin", null, 0, null, null, null, null, null, 0, 20));
        assertEquals(ErrorCode.VALIDATION_ERROR, badFilter.code());

        BusinessException badRange = assertThrows(BusinessException.class,
                () -> service.listAdminReviews("clerk_admin", null, null, null, null,
                        LocalDate.of(2026, 12, 15), LocalDate.of(2026, 12, 10), null, 0, 20));
        assertEquals(ErrorCode.VALIDATION_ERROR, badRange.code());
        assertNotNull(badRange.getMessage());
        assertFalse(badRange.getMessage().isBlank());

        BusinessException badSort = assertThrows(BusinessException.class,
                () -> service.listAdminReviews("clerk_admin", null, null, null, null,
                        null, null, "rating,up", 0, 20));
        assertEquals(ErrorCode.VALIDATION_ERROR, badSort.code());

        when(repo.findProductIdByReviewId(999L)).thenReturn(Optional.empty());
        BusinessException missing = assertThrows(BusinessException.class,
                () -> service.updateVisibility("clerk_admin", 999L, false));
        assertEquals(ErrorCode.REV_NOT_FOUND, missing.code());
    }

    @Test
    void lockedAdminWithInvalidSortReceivesAccountLocked() {
        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.listAdminReviews("clerk_locked_admin", null, null, null, null,
                        null, null, "invalid,desc", 0, 20));
        assertEquals(ErrorCode.AUTH_ACCOUNT_LOCKED, ex.code());
        verifyNoInteractions(repo);
    }

    @Test
    void createReviewRatingAndCommentLengthBoundaries() {
        assertEquals(ErrorCode.VALIDATION_ERROR, assertThrows(BusinessException.class,
                () -> service.createReview("clerk_cust", 100L, new CreateReviewRequest(50L, 0, "Quá thấp"))).code());
        assertEquals(ErrorCode.VALIDATION_ERROR, assertThrows(BusinessException.class,
                () -> service.createReview("clerk_cust", 100L, new CreateReviewRequest(50L, 1, "C".repeat(2001)))).code());

        OffsetDateTime now = OffsetDateTime.now();
        String maxComment = "C".repeat(2000);
        when(repo.lockProduct(100L)).thenReturn(Optional.of(new ReviewRepository.ProductRef(100L, "ACTIVE")));
        when(repo.hasCompletedOrderWithProduct(10L, 50L, 100L)).thenReturn(true);
        when(repo.existsReview(10L, 100L, 50L)).thenReturn(false);
        when(repo.insertReview(10L, 100L, 50L, 1, maxComment)).thenReturn(new ReviewRepository.InsertedReview(8L, now, now));
        when(repo.recalculateProductRating(100L)).thenReturn(new ReviewRepository.RatingStats(new BigDecimal("1.00"), 1));

        ReviewResponse minRes = service.createReview("clerk_cust", 100L, new CreateReviewRequest(50L, 1, maxComment));
        assertEquals(1, minRes.rating());
        assertEquals(2000, minRes.comment().length());
    }

    @Test
    void adminUpdateVisibilityRecalculatesRatingAndValidatesInput() {
        assertEquals(ErrorCode.VALIDATION_ERROR, assertThrows(BusinessException.class,
                () -> service.updateVisibility("clerk_admin", 10L, null)).code());

        OffsetDateTime now = OffsetDateTime.now();
        ReviewDtos.AdminReviewItem hiddenItem = new ReviewDtos.AdminReviewItem(
                10L, 100L, "Ryzen 7", "ryzen-7", BigDecimal.ZERO, 0, 50L, "SOOPI-50",
                10L, "Khách", "khach@example.com", 5, "Tốt", true, false, now, now);
        when(repo.findProductIdByReviewId(10L)).thenReturn(Optional.of(100L));
        when(repo.updateVisibility(10L, false)).thenReturn(1);
        when(repo.findAdminReviewById(10L)).thenReturn(Optional.of(hiddenItem));

        ReviewDtos.AdminReviewItem result = service.updateVisibility("clerk_admin", 10L, false);
        assertFalse(result.isVisible());
        verify(repo).lockProduct(100L);
        verify(repo).recalculateProductRating(100L);
    }

    private static User user(long id, String name, User.Role role, User.Status status) {
        User u = new User();
        u.setId(id);
        u.setFullName(name);
        u.setRole(role);
        u.setStatus(status);
        return u;
    }
}
