package vn.soopishop.review;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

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
}
