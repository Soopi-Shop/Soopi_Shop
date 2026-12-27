package vn.soopishop.review;

import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.review.ReviewDtos.AdminReviewItem;
import vn.soopishop.review.ReviewDtos.AdminReviewList;
import vn.soopishop.review.ReviewDtos.AdminReviewSort;
import vn.soopishop.review.ReviewDtos.UpdateVisibilityRequest;

import java.time.LocalDate;

/**
 * Admin review moderation APIs (N1-37, BF-08, FR-OMS-03, API-ADM-REV-01).
 */
@RestController
@RequestMapping("/api/v1/admin/reviews")
@PreAuthorize("hasRole('ADMIN')")
public class AdminReviewController {

    private final ReviewService service;

    public AdminReviewController(ReviewService service) {
        this.service = service;
    }

    @GetMapping
    public ApiResponse<AdminReviewList> list(
            Authentication auth,
            @RequestParam(required = false) Boolean visible,
            @RequestParam(required = false) Integer rating,
            @RequestParam(required = false) Long productId,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        AdminReviewSort.parse(sort);
        ReviewService.AdminReviewResult result = service.listAdminReviews(
                auth.getName(), visible, rating, productId, keyword, fromDate, toDate, sort, page, size);
        return ApiResponse.ok("Lấy danh sách đánh giá thành công", result.data(), result.meta());
    }

    @PatchMapping("/{reviewId}/visibility")
    public ApiResponse<AdminReviewItem> updateVisibility(Authentication auth,
                                                         @PathVariable long reviewId,
                                                         @Valid @RequestBody UpdateVisibilityRequest request) {
        AdminReviewItem updated = service.updateVisibility(auth.getName(), reviewId, request.isVisible());
        String msg = Boolean.TRUE.equals(request.isVisible())
                ? "Hiển thị đánh giá thành công"
                : "Ẩn đánh giá thành công";
        return ApiResponse.ok(msg, updated);
    }
}
