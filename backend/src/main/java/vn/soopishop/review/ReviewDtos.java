package vn.soopishop.review;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;

/** DTOs for N1-37 product reviews and admin moderation (BF-05, BF-08, API-REV-02, API-ADM-REV-01). */
public final class ReviewDtos {

    private ReviewDtos() {}

    public record CreateReviewRequest(
            @NotNull(message = "Mã đơn hàng không được để trống")
            Long orderId,
            @NotNull(message = "Điểm đánh giá không được để trống")
            @Min(value = 1, message = "Điểm đánh giá phải từ 1 đến 5 sao")
            @Max(value = 5, message = "Điểm đánh giá phải từ 1 đến 5 sao")
            Integer rating,
            @Size(max = 2000, message = "Nội dung nhận xét tối đa 2000 ký tự")
            String comment
    ) {}

    public record UpdateVisibilityRequest(
            @NotNull(message = "Trạng thái hiển thị không được để trống")
            Boolean isVisible
    ) {}

    public record ReviewResponse(
            long id,
            long productId,
            long orderId,
            String reviewerName,
            int rating,
            String comment,
            boolean isVerifiedPurchase,
            boolean isVisible,
            BigDecimal productAvgRating,
            int productReviewCount,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt
    ) {}

    public record EligibleOrderItem(
            long orderId,
            String orderCode,
            OffsetDateTime orderedAt
    ) {}

    public record ReviewEligibilityResponse(
            long productId,
            boolean canReview,
            boolean alreadyReviewedAll,
            List<EligibleOrderItem> eligibleOrders
    ) {}

    public record AdminReviewItem(
            long id,
            long productId,
            String productName,
            String productSlug,
            BigDecimal productAvgRating,
            int productReviewCount,
            long orderId,
            String orderCode,
            long userId,
            String reviewerName,
            String reviewerEmail,
            int rating,
            String comment,
            boolean isVerifiedPurchase,
            boolean isVisible,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt
    ) {}

    public record AdminReviewList(List<AdminReviewItem> items) {}

    public enum AdminReviewSort {
        CREATED_AT_DESC("createdAt,desc", "ORDER BY r.created_at DESC, r.id DESC"),
        CREATED_AT_ASC("createdAt,asc", "ORDER BY r.created_at ASC, r.id ASC"),
        RATING_DESC("rating,desc", "ORDER BY r.rating DESC, r.created_at DESC, r.id DESC"),
        RATING_ASC("rating,asc", "ORDER BY r.rating ASC, r.created_at DESC, r.id DESC");

        private final String metaValue;
        private final String orderByClause;

        AdminReviewSort(String metaValue, String orderByClause) {
            this.metaValue = metaValue;
            this.orderByClause = orderByClause;
        }

        public String metaValue() {
            return metaValue;
        }

        public String orderByClause() {
            return orderByClause;
        }

        public static AdminReviewSort parse(String raw) {
            if (raw == null || raw.isBlank()) {
                return CREATED_AT_DESC;
            }
            return switch (raw.trim().toLowerCase(Locale.ROOT)) {
                case "createdat,desc" -> CREATED_AT_DESC;
                case "createdat,asc" -> CREATED_AT_ASC;
                case "rating,desc" -> RATING_DESC;
                case "rating,asc" -> RATING_ASC;
                default -> throw new BusinessException(
                        ErrorCode.VALIDATION_ERROR,
                        "Tham số sắp xếp đánh giá không hợp lệ",
                        null
                );
            };
        }
    }
}
