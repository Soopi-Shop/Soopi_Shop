package vn.soopishop.order;

import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.order.OrderDtos.AdminOrderPage;
import vn.soopishop.order.OrderDtos.OrderDetail;
import vn.soopishop.order.OrderDtos.TransitionOrderRequest;

@RestController
@RequestMapping("/api/v1/admin/orders")
@PreAuthorize("hasAnyRole('STAFF', 'ADMIN')")
public class AdminOrderController {

    private final OrderService orders;

    public AdminOrderController(OrderService orders) {
        this.orders = orders;
    }

    @GetMapping
    public ApiResponse<AdminOrderPage> list(Authentication auth,
                                            @RequestParam(required = false) String status,
                                            @RequestParam(required = false) String query,
                                            @RequestParam(defaultValue = "0") int page,
                                            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok("Lấy danh sách đơn hàng thành công",
                orders.adminOrders(auth.getName(), status, query, page, size));
    }

    @GetMapping("/{orderId}")
    public ApiResponse<OrderDetail> detail(Authentication auth, @PathVariable long orderId) {
        return ApiResponse.ok("Lấy chi tiết đơn hàng thành công",
                orders.adminOrder(auth.getName(), orderId));
    }

    @PutMapping("/{orderId}/status")
    public ApiResponse<OrderDetail> transition(Authentication auth, @PathVariable long orderId,
                                               @Valid @RequestBody TransitionOrderRequest request) {
        return ApiResponse.ok("Cập nhật trạng thái đơn hàng thành công",
                orders.transition(auth.getName(), orderId, request.status(), request.note()));
    }
}
