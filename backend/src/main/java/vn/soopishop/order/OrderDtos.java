package vn.soopishop.order;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

public final class OrderDtos {

    private OrderDtos() {}

    public enum Status {
        PENDING, CONFIRMED, PROCESSING, SHIPPING, COMPLETED, CANCELLED
    }

    public record CancelOrderRequest(
            @NotBlank @Size(max = 500) String reason
    ) {}

    public record TransitionOrderRequest(
            @NotNull Status status,
            @Size(max = 500) String note
    ) {}

    public record OrderSummary(
            long id,
            String orderCode,
            Status status,
            String paymentMethod,
            String paymentStatus,
            BigDecimal finalTotal,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt
    ) {}

    public record OrderItemResponse(
            long id,
            long productId,
            long variantId,
            String productName,
            String variantName,
            String sku,
            BigDecimal listPrice,
            BigDecimal unitPrice,
            int quantity,
            BigDecimal lineSubtotal
    ) {}

    public record StatusHistoryResponse(
            Status fromStatus,
            Status toStatus,
            String changedBy,
            String note,
            OffsetDateTime changedAt
    ) {}

    public record OrderDetail(
            long id,
            String orderCode,
            Status status,
            String paymentMethod,
            String paymentStatus,
            String recipientName,
            String recipientPhone,
            String shippingAddress,
            String note,
            BigDecimal subtotal,
            BigDecimal voucherDiscount,
            BigDecimal shippingFee,
            BigDecimal finalTotal,
            String cancelReason,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt,
            List<OrderItemResponse> items,
            List<StatusHistoryResponse> statusHistory
    ) {}

    public record OrderPage(
            List<OrderSummary> items,
            int page,
            int size,
            long totalElements,
            int totalPages
    ) {}

    public record AdminOrderSummary(
            long id,
            String orderCode,
            Status status,
            String paymentMethod,
            String paymentStatus,
            String recipientName,
            String recipientPhone,
            BigDecimal finalTotal,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt
    ) {}

    public record AdminOrderPage(
            List<AdminOrderSummary> items,
            int page,
            int size,
            long totalElements,
            int totalPages
    ) {}
}
