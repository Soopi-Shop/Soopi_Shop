package vn.soopishop.review;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.review.ReviewDtos.CreateReviewRequest;
import vn.soopishop.review.ReviewDtos.ReviewEligibilityResponse;
import vn.soopishop.review.ReviewDtos.ReviewResponse;

/**
 * Customer review APIs (N1-37, BF-05, FR-REV-01, FR-REV-02, BR-REV-01).
 *
 * <ul>
 *   <li>API-REV-02: {@code POST /api/v1/products/{productId}/reviews}</li>
 *   <li>Eligibility helper: {@code GET /api/v1/products/{productId}/reviews/eligibility}</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1/products/{productId}/reviews")
public class ReviewController {

    private final ReviewService service;

    public ReviewController(ReviewService service) {
        this.service = service;
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @GetMapping("/eligibility")
    public ApiResponse<ReviewEligibilityResponse> eligibility(Authentication auth, @PathVariable long productId) {
        return ApiResponse.ok("Kiểm tra điều kiện đánh giá thành công", service.eligibility(auth.getName(), productId));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<ReviewResponse> create(Authentication auth,
                                              @PathVariable long productId,
                                              @Valid @RequestBody CreateReviewRequest request) {
        return ApiResponse.ok("Gửi đánh giá sản phẩm thành công", service.createReview(auth.getName(), productId, request));
    }
}
