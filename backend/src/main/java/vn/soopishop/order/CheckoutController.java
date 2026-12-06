package vn.soopishop.order;

import jakarta.validation.Valid;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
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
    private final OrderService orders;
    private final PaymentService payments;

    public CheckoutController(CheckoutService checkout, OrderService orders, PaymentService payments) {
        this.checkout = checkout;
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
                                                     HttpServletRequest servletRequest) {
        long orderId = checkout.createOrder(auth.getName(), request);
        PaymentAttemptResponse paymentAttempt = request.paymentMethod() == CheckoutDtos.PaymentMethod.SANDBOX
                ? payments.createAttempt(auth.getName(), orderId,
                new CreatePaymentRequest(Provider.VNPAY_SANDBOX), servletRequest.getRemoteAddr())
                : null;
        OrderDetail order = orders.customerOrder(auth.getName(), orderId);
        return ApiResponse.ok("Đặt hàng thành công", new CheckoutResponse(order, paymentAttempt));
    }
}
