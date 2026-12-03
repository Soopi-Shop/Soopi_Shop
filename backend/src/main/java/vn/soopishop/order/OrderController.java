package vn.soopishop.order;

import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.order.OrderDtos.CancelOrderRequest;
import vn.soopishop.order.OrderDtos.OrderDetail;
import vn.soopishop.order.OrderDtos.OrderPage;
import vn.soopishop.order.OrderDtos.TransitionOrderRequest;

@RestController
@RequestMapping("/api/v1/orders")
public class OrderController {

    private final OrderService orders;

    public OrderController(OrderService orders) {
        this.orders = orders;
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @GetMapping
    public ApiResponse<OrderPage> customerOrders(Authentication auth,
                                                  @RequestParam(required = false) String status,
                                                  @RequestParam(defaultValue = "0") int page,
                                                  @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok("Lấy danh sách đơn hàng thành công",
                orders.customerOrders(auth.getName(), status, page, size));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @GetMapping("/{orderId}")
    public ApiResponse<OrderDetail> customerOrder(Authentication auth, @PathVariable long orderId) {
        return ApiResponse.ok("Lấy chi tiết đơn hàng thành công",
                orders.customerOrder(auth.getName(), orderId));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PostMapping("/{orderId}/cancel")
    public ApiResponse<OrderDetail> cancelOrder(Authentication auth, @PathVariable long orderId,
                                                @Valid @RequestBody CancelOrderRequest request) {
        return ApiResponse.ok("Hủy đơn hàng thành công",
                orders.cancelCustomerOrder(auth.getName(), orderId, request.reason()));
    }

    @PreAuthorize("hasAnyRole('STAFF', 'ADMIN')")
    @PutMapping("/{orderId}/status")
    public ApiResponse<OrderDetail> transition(Authentication auth, @PathVariable long orderId,
                                               @Valid @RequestBody TransitionOrderRequest request) {
        return ApiResponse.ok("Cập nhật trạng thái đơn hàng thành công",
                orders.transition(auth.getName(), orderId, request.status(), request.note()));
    }
}
