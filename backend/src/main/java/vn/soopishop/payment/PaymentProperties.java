package vn.soopishop.payment;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.payment")
public record PaymentProperties(
        boolean mockEnabled,
        String frontendResultUrl,
        VnPay vnpay
) {
    public record VnPay(
            boolean enabled,
            String paymentUrl,
            String tmnCode,
            String hashSecret,
            String returnUrl,
            String ipnUrl,
            int expireMinutes
    ) {}
}
