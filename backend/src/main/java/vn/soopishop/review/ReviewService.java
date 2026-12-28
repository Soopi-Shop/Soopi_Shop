package vn.soopishop.review;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.PageMeta;
import vn.soopishop.review.ReviewDtos.AdminReviewItem;
import vn.soopishop.review.ReviewDtos.AdminReviewList;
import vn.soopishop.review.ReviewDtos.AdminReviewSort;
import vn.soopishop.review.ReviewDtos.CreateReviewRequest;
import vn.soopishop.review.ReviewDtos.EligibleOrderItem;
import vn.soopishop.review.ReviewDtos.ReviewEligibilityResponse;
import vn.soopishop.review.ReviewDtos.ReviewResponse;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

/** Business rules for N1-37: Verified Purchase reviews (BR-REV-01) and Admin moderation (FR-OMS-03). */
@Service
public class ReviewService {

    private static final int MAX_PAGE_SIZE = 100;
    private static final int MAX_COMMENT_LENGTH = 2000;
    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    public record AdminReviewResult(AdminReviewList data, PageMeta meta) {}

    private final ReviewRepository reviews;
    private final UserAccountService accounts;

    public ReviewService(ReviewRepository reviews, UserAccountService accounts) {
        this.reviews = reviews;
        this.accounts = accounts;
    }

    @Transactional(readOnly = true)
    public ReviewEligibilityResponse eligibility(String clerkUserId, long productId) {
        User user = requireActiveCustomer(clerkUserId);
        ReviewRepository.ProductRef product = reviews.findProduct(productId)
                .filter(p -> !"INACTIVE".equals(p.status()))
                .orElseThrow(() -> new BusinessException(ErrorCode.CATALOG_NOT_FOUND, "Không tìm thấy sản phẩm", null));

        List<EligibleOrderItem> eligibleOrders = reviews.findEligibleCompletedOrders(user.getId(), product.id());
        boolean canReview = !eligibleOrders.isEmpty();
        boolean alreadyReviewedAll = !canReview && reviews.countReviewedCompletedOrders(user.getId(), product.id()) > 0;
        return new ReviewEligibilityResponse(product.id(), canReview, alreadyReviewedAll, eligibleOrders);
    }

    @Transactional
    public ReviewResponse createReview(String clerkUserId, long productId, CreateReviewRequest request) {
        User user = requireActiveCustomer(clerkUserId);
        if (request == null || request.orderId() == null || request.rating() == null) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Thiếu thông tin đánh giá bắt buộc", null);
        }
        int rating = request.rating();
        if (rating < 1 || rating > 5) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Điểm đánh giá phải từ 1 đến 5 sao", null);
        }
        String normalizedComment = normalizeComment(request.comment());

        ReviewRepository.ProductRef product = reviews.lockProduct(productId)
                .filter(p -> !"INACTIVE".equals(p.status()))
                .orElseThrow(() -> new BusinessException(ErrorCode.CATALOG_NOT_FOUND, "Không tìm thấy sản phẩm", null));

        if (!reviews.hasCompletedOrderWithProduct(user.getId(), request.orderId(), product.id())) {
            throw new BusinessException(ErrorCode.REV_NOT_VERIFIED_PURCHASE);
        }
        if (reviews.existsReview(user.getId(), product.id(), request.orderId())) {
            throw new BusinessException(ErrorCode.REV_ALREADY_REVIEWED);
        }

        ReviewRepository.InsertedReview inserted;
        try {
            inserted = reviews.insertReview(user.getId(), product.id(), request.orderId(), rating, normalizedComment);
        } catch (DataIntegrityViolationException ex) {
            String detail = ex.getMostSpecificCause() != null ? ex.getMostSpecificCause().getMessage() : "";
            if (detail != null && detail.contains("uq_reviews_user_product_order")) {
                throw new BusinessException(ErrorCode.REV_ALREADY_REVIEWED);
            }
            throw ex;
        }

        ReviewRepository.RatingStats stats = reviews.recalculateProductRating(product.id());
        String reviewerName = (user.getFullName() == null || user.getFullName().isBlank())
                ? "Khách hàng"
                : user.getFullName().trim();

        return new ReviewResponse(
                inserted.id(),
                product.id(),
                request.orderId(),
                reviewerName,
                rating,
                normalizedComment,
                true,
                true,
                stats.avgRating(),
                stats.reviewCount(),
                inserted.createdAt(),
                inserted.updatedAt()
        );
    }

    @Transactional(readOnly = true)
    public AdminReviewResult listAdminReviews(String clerkUserId, Boolean visible, Integer rating, Long productId,
                                              String keyword, LocalDate fromDate, LocalDate toDate, String sort,
                                              int page, int size) {
        requireActiveAdmin(clerkUserId);
        if (page < 0 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Tham số phân trang không hợp lệ", null);
        }
        if (rating != null && (rating < 1 || rating > 5)) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Bộ lọc số sao phải từ 1 đến 5", null);
        }
        if (productId != null && productId <= 0) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Mã sản phẩm không hợp lệ", null);
        }
        if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) {
            throw new BusinessException(
                    ErrorCode.VALIDATION_ERROR,
                    "Ngày bắt đầu không được lớn hơn ngày kết thúc",
                    Map.of("field", "fromDate")
            );
        }
        AdminReviewSort resolvedSort = AdminReviewSort.parse(sort);
        OffsetDateTime fromInclusive = fromDate == null
                ? null
                : fromDate.atStartOfDay(VIETNAM_ZONE).toOffsetDateTime();
        OffsetDateTime toExclusive = toDate == null
                ? null
                : toDate.plusDays(1).atStartOfDay(VIETNAM_ZONE).toOffsetDateTime();

        ReviewRepository.AdminReviewPage result = reviews.findAdminReviews(
                visible, rating, productId, keyword, fromInclusive, toExclusive, resolvedSort, page, size);
        return new AdminReviewResult(
                new AdminReviewList(result.items()),
                PageMeta.of(page, size, result.totalElements(), resolvedSort.metaValue())
        );
    }

    @Transactional
    public AdminReviewItem updateVisibility(String clerkUserId, long reviewId, Boolean isVisible) {
        requireActiveAdmin(clerkUserId);
        if (isVisible == null) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Trạng thái hiển thị không được để trống", null);
        }

        long productId = reviews.findProductIdByReviewId(reviewId)
                .orElseThrow(() -> new BusinessException(ErrorCode.REV_NOT_FOUND));

        // Lock product row first (same order as createReview) to serialize avg_rating & review_count updates.
        reviews.lockProduct(productId);
        int updated = reviews.updateVisibility(reviewId, isVisible);
        if (updated == 0) {
            throw new BusinessException(ErrorCode.REV_NOT_FOUND);
        }
        reviews.recalculateProductRating(productId);
        return reviews.findAdminReviewById(reviewId)
                .orElseThrow(() -> new BusinessException(ErrorCode.REV_NOT_FOUND));
    }

    private User requireActiveCustomer(String clerkUserId) {
        User user = accounts.loadOrProvision(clerkUserId);
        if (user.getStatus() == User.Status.LOCKED) {
            throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        }
        if (user.getRole() != User.Role.CUSTOMER) {
            throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        }
        return user;
    }

    private User requireActiveAdmin(String clerkUserId) {
        User user = accounts.loadOrProvision(clerkUserId);
        if (user.getStatus() == User.Status.LOCKED) {
            throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        }
        if (user.getRole() != User.Role.ADMIN) {
            throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        }
        return user;
    }

    private static String normalizeComment(String comment) {
        if (comment == null) {
            return null;
        }
        String trimmed = comment.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        if (trimmed.length() > MAX_COMMENT_LENGTH) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Nội dung nhận xét tối đa 2000 ký tự", null);
        }
        return trimmed;
    }
}
