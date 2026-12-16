package vn.soopishop.payment;

import jakarta.validation.Valid;
import org.springframework.context.annotation.Profile;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.payment.PaymentDtos.MockResultRequest;

@RestController
@Profile("!prod & !production & (dev | test | uat)")
public class MockPaymentController {

    private final PaymentService payments;

    public MockPaymentController(PaymentService payments) {
        this.payments = payments;
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PostMapping("/api/v1/payments/{paymentId}/mock-result")
    public ApiResponse<Void> completeMockPayment(Authentication auth, @PathVariable long paymentId,
                                                 @Valid @RequestBody MockResultRequest request) {
        payments.completeMockAttempt(auth.getName(), paymentId, request.result());
        return ApiResponse.ok("Đã cập nhật kết quả thanh toán Mock", null);
    }
}
