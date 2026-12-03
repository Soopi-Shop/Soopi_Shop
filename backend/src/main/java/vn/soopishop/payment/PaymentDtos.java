package vn.soopishop.payment;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.NotNull;

public final class PaymentDtos {

    private PaymentDtos() {}

    public enum Provider {
        VNPAY_SANDBOX, MOCK_GATEWAY, COD
    }

    public enum Result {
        SUCCESS, FAILED
    }

    public enum PaymentStatus {
        PENDING, SUCCESS, FAILED, REFUNDED
    }

    public record CreatePaymentRequest(@NotNull Provider provider) {}

    public record PaymentAttemptResponse(
            long paymentId,
            String transactionRef,
            Provider provider,
            String status,
            String redirectUrl
    ) {}

    public record MockResultRequest(@NotNull Result result) {}

    public record VnPayIpnResponse(
            @JsonProperty("RspCode") String rspCode,
            @JsonProperty("Message") String message
    ) {}

    public record PaymentReturnInfo(long orderId, String paymentStatus) {}
}
