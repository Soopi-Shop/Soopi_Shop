package vn.soopishop.payment;

import org.springframework.stereotype.Component;
import vn.soopishop.order.OrderRepository.OrderRow;

import java.math.RoundingMode;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Map;
import java.util.TreeMap;

@Component
public class VnPayGateway {

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter VNPAY_DATE = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");

    private final PaymentProperties properties;

    public VnPayGateway(PaymentProperties properties) {
        this.properties = properties;
    }

    public String createPaymentUrl(OrderRow order, String transactionRef, String clientIp) {
        PaymentProperties.VnPay config = properties.vnpay();
        ZonedDateTime now = ZonedDateTime.now(VIETNAM_ZONE);
        TreeMap<String, String> parameters = new TreeMap<>();
        parameters.put("vnp_Version", "2.1.0");
        parameters.put("vnp_Command", "pay");
        parameters.put("vnp_TmnCode", config.tmnCode());
        parameters.put("vnp_Amount", order.finalTotal().movePointRight(2)
                .setScale(0, RoundingMode.UNNECESSARY).toPlainString());
        parameters.put("vnp_CurrCode", "VND");
        parameters.put("vnp_TxnRef", transactionRef);
        parameters.put("vnp_OrderInfo", "Thanh toan don hang " + order.orderCode());
        parameters.put("vnp_OrderType", "other");
        parameters.put("vnp_Locale", "vn");
        parameters.put("vnp_ReturnUrl", config.returnUrl());
        parameters.put("vnp_IpAddr", clientIp);
        parameters.put("vnp_CreateDate", VNPAY_DATE.format(now));
        parameters.put("vnp_ExpireDate", VNPAY_DATE.format(now.plusMinutes(config.expireMinutes())));

        String signature = VnPaySignature.sign(parameters, config.hashSecret());
        String query = parameters.entrySet().stream()
                .map(entry -> VnPaySignature.encode(entry.getKey()) + "="
                        + VnPaySignature.encode(entry.getValue()))
                .collect(java.util.stream.Collectors.joining("&"));
        return config.paymentUrl() + "?" + query + "&vnp_SecureHash=" + signature;
    }

    public boolean verify(Map<String, String> parameters) {
        return VnPaySignature.verify(parameters, properties.vnpay().hashSecret());
    }
}
