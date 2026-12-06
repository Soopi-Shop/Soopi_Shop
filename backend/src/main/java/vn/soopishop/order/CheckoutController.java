package vn.soopishop.order;

import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.order.CheckoutDtos.CheckoutContext;
import vn.soopishop.order.CheckoutDtos.CheckoutRequest;
import vn.soopishop.order.CheckoutDtos.PricePreview;
import vn.soopishop.order.OrderDtos.OrderDetail;

@RestController
@RequestMapping("/api/v1/checkout")
public class CheckoutController {

    private final CheckoutService checkout;
    private final OrderService orders;

    public CheckoutController(CheckoutService checkout, OrderService orders) {
        this.checkout = checkout;
        this.orders = orders;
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
    public ApiResponse<OrderDetail> createOrder(Authentication auth,
                                                @Valid @RequestBody CheckoutRequest request) {
        long orderId = checkout.createOrder(auth.getName(), request);
        return ApiResponse.ok("Đặt hàng thành công",
                orders.customerOrder(auth.getName(), orderId));
    }
}
