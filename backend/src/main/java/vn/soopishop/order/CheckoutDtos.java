package vn.soopishop.order;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import vn.soopishop.order.OrderDtos.OrderDetail;
import vn.soopishop.payment.PaymentDtos.PaymentAttemptResponse;

import java.math.BigDecimal;
import java.util.List;

public final class CheckoutDtos {

    private CheckoutDtos() {}

    public enum PaymentMethod {
        COD, SANDBOX
    }

    public record AddressOption(
            long id,
            String recipientName,
            String recipientPhone,
            String province,
            String district,
            String ward,
            String streetAddress,
            boolean isDefault
    ) {}

    public record CartLine(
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

    public record CheckoutContext(
            List<AddressOption> addresses,
            List<CartLine> items,
            BigDecimal subtotal,
            BigDecimal shippingFee,
            BigDecimal finalTotal
    ) {}

    public record NewAddress(
            @NotBlank @Size(max = 150) String recipientName,
            @NotBlank @Size(max = 20) String recipientPhone,
            @NotBlank @Size(max = 100) String province,
            @NotBlank @Size(max = 100) String district,
            @NotBlank @Size(max = 100) String ward,
            @NotBlank @Size(max = 255) String streetAddress
    ) {}

    public record CheckoutRequest(
            Long addressId,
            @Valid NewAddress newAddress,
            @NotNull PaymentMethod paymentMethod,
            @Size(max = 50) String voucherCode,
            @Size(max = 500) String note
    ) {}

    public record PreviewRequest(@Size(max = 50) String voucherCode) {}

    public record PricePreview(
            BigDecimal subtotal,
            BigDecimal voucherDiscount,
            BigDecimal shippingFee,
            BigDecimal finalTotal
    ) {}

    public record CheckoutResponse(OrderDetail order, PaymentAttemptResponse paymentAttempt) {}
}
