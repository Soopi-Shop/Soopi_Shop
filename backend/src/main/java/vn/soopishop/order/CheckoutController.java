package vn.soopishop.order;

import jakarta.validation.Valid;
import jakarta.servlet.http.HttpServletRequest;
import io.swagger.v3.oas.annotations.Parameter;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.order.CheckoutDtos.CheckoutContext;
import vn.soopishop.order.CheckoutDtos.CheckoutResponse;
import vn.soopishop.order.CheckoutDtos.CheckoutRequest;
import vn.soopishop.order.CheckoutDtos.PricePreview;
import vn.soopishop.order.OrderDtos.OrderDetail;
import vn.soopishop.payment.PaymentDtos.CreatePaymentRequest;
import vn.soopishop.payment.PaymentDtos.PaymentAttemptResponse;
import vn.soopishop.payment.PaymentDtos.Provider;
import vn.soopishop.payment.PaymentService;

@RestController
@RequestMapping("/api/v1/checkout")
public class CheckoutController {

    private final CheckoutService checkout;
    private final CheckoutIdempotencyService idempotency;
    private final OrderService orders;
    private final PaymentService payments;

    public CheckoutController(CheckoutService checkout, CheckoutIdempotencyService idempotency,
                              OrderService orders, PaymentService payments) {
        this.checkout = checkout;
        this.idempotency = idempotency;
        this.orders = orders;
        this.payments = payments;
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @GetMapping("/context")
    public ApiResponse<CheckoutContext> context(Authentication auth) {
        return ApiResponse.ok("Lấy thông tin checkout thành công", checkout.context(auth.getName()));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PostMapping("/preview")
    public ApiResponse<PricePreview> preview(Authentication auth,
                                              @Valid @RequestBody CheckoutDtos.PreviewRequest request) {
        return ApiResponse.ok("Tính tổng tiền checkout thành công",
                checkout.preview(auth.getName(), request.voucherCode()));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PostMapping("/orders")
    public ApiResponse<CheckoutResponse> createOrder(Authentication auth,
                                                     @Valid @RequestBody CheckoutRequest request,
                                                     @Parameter(description = "Unique key per checkout attempt; reuse it with the same payload for retries",
                                                             required = true, example = "7f585d92-33c9-4c97-a980-6ecfd13a44ac")
                                                     @RequestHeader(value = "Idempotency-Key", required = false)
                                                     String idempotencyKey,
                                                     HttpServletRequest servletRequest) {
        CheckoutResponse result = idempotency.execute(auth.getName(), idempotencyKey, request,
                requestHash -> checkout.findExistingOrderId(auth.getName(), idempotencyKey, requestHash)
                        .map(orderId -> checkoutResponse(auth, orderId, request, servletRequest))
                        .orElse(null),
                requestHash -> {
                    CheckoutService.PlacedOrder placed = checkout.placeOrder(
                            auth.getName(), request, idempotencyKey, requestHash, servletRequest.getRemoteAddr());
                    if (placed.paymentAttempt() != null || request.paymentMethod() != CheckoutDtos.PaymentMethod.SANDBOX) {
                        return new CheckoutResponse(orders.customerOrder(auth.getName(), placed.orderId()),
                                placed.paymentAttempt());
                    }
                    return checkoutResponse(auth, placed.orderId(), request, servletRequest);
                });
        return ApiResponse.ok("Đặt hàng thành công", result);
    }

    private CheckoutResponse checkoutResponse(Authentication auth, long orderId, CheckoutRequest request,
                                              HttpServletRequest servletRequest) {
        OrderDetail order = orders.customerOrder(auth.getName(), orderId);
        PaymentAttemptResponse paymentAttempt = request.paymentMethod() == CheckoutDtos.PaymentMethod.SANDBOX
                && order.status() == OrderDtos.Status.PENDING
                && ("UNPAID".equals(order.paymentStatus()) || "FAILED".equals(order.paymentStatus()))
                ? payments.createAttempt(auth.getName(), orderId,
                new CreatePaymentRequest(Provider.VNPAY_SANDBOX), servletRequest.getRemoteAddr())
                : null;
        return new CheckoutResponse(order, paymentAttempt);
    }
}
