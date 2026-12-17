package vn.soopishop.payment;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.order.OrderRepository;
import vn.soopishop.order.OrderRepository.OrderRow;
import vn.soopishop.payment.PaymentDtos.CreatePaymentRequest;
import vn.soopishop.payment.PaymentDtos.PaymentAttemptResponse;
import vn.soopishop.payment.PaymentDtos.PaymentStatus;
import vn.soopishop.payment.PaymentDtos.PaymentReturnInfo;
import vn.soopishop.payment.PaymentDtos.Provider;
import vn.soopishop.payment.PaymentDtos.Result;
import vn.soopishop.payment.PaymentDtos.VnPayIpnResponse;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
public class PaymentService {

    private static final String VNPAY_ORDER_METHOD = "SANDBOX";
    private static final String MOCK_ORDER_METHOD = "MOCK";
    private static final String COD_ORDER_METHOD = "COD";

    private final OrderRepository orders;
    private final PaymentRepository payments;
    private final UserAccountService accounts;
    private final PaymentProperties properties;
    private final VnPayGateway vnPayGateway;
    private final ObjectMapper objectMapper;
    private final Environment environment;

    public PaymentService(OrderRepository orders, PaymentRepository payments, UserAccountService accounts,
                          PaymentProperties properties, VnPayGateway vnPayGateway,
                          ObjectMapper objectMapper, Environment environment) {
        this.orders = orders;
        this.payments = payments;
        this.accounts = accounts;
        this.properties = properties;
        this.vnPayGateway = vnPayGateway;
        this.objectMapper = objectMapper;
        this.environment = environment;
    }

    @Transactional
    public PaymentAttemptResponse createAttempt(String clerkUserId, long orderId,
                                                CreatePaymentRequest request, String clientIp) {
        User actor = customer(clerkUserId);
        OrderRow order = orders.findById(orderId, actor.getId(), true)
                .orElseThrow(() -> new BusinessException(ErrorCode.ORDER_NOT_FOUND));
        if (!"PENDING".equals(order.status())
                || !("UNPAID".equals(order.paymentStatus()) || "FAILED".equals(order.paymentStatus()))) {
            throw new BusinessException(ErrorCode.PAYMENT_INVALID_STATE);
        }

        Provider provider = resolveProvider(request.provider());
        Optional<PaymentRepository.PaymentRow> latest = payments.latestForOrder(orderId);
        if (latest.isPresent() && latest.get().status() == PaymentStatus.PENDING) {
            PaymentRepository.PaymentRow active = latest.get();
            if (active.provider() == provider) {
                String redirectUrl = provider == Provider.VNPAY_SANDBOX
                        ? vnPayGateway.createPaymentUrl(order, active.transactionRef(), clientIp)
                        : null;
                return response(active, redirectUrl);
            }
            // Supersede an abandoned or fallback-triggered pending attempt when switching providers.
            payments.failPendingAttempts(orderId);
        }

        if (provider == Provider.VNPAY_SANDBOX) {
            requireVnPayConfiguration();
        }
        String transactionRef = UUID.randomUUID().toString().replace("-", "");
        String orderMethod = orderMethod(provider);
        payments.setOrderPaymentMethod(orderId, orderMethod);
        long paymentId = payments.createAttempt(orderId, provider, transactionRef, order.finalTotal());
        String redirectUrl = provider == Provider.VNPAY_SANDBOX
                ? vnPayGateway.createPaymentUrl(order, transactionRef, clientIp)
                : null;
        return new PaymentAttemptResponse(paymentId, transactionRef, provider,
                PaymentStatus.PENDING.name(), redirectUrl);
    }

    @Transactional
    public void completeMockAttempt(String clerkUserId, long paymentId, Result result) {
        User actor = customer(clerkUserId);
        PaymentRepository.PaymentRow payment = payments.findById(paymentId)
                .orElseThrow(() -> new BusinessException(ErrorCode.PAYMENT_NOT_FOUND));
        OrderRow order = orders.findById(payment.orderId(), actor.getId(), true)
                .orElseThrow(() -> new BusinessException(ErrorCode.PAYMENT_NOT_FOUND));
        PaymentRepository.PaymentRow locked = payments.findByIdForUpdate(paymentId)
                .orElseThrow(() -> new BusinessException(ErrorCode.PAYMENT_NOT_FOUND));
        if (!mockAvailable() || locked.provider() != Provider.MOCK_GATEWAY
                || locked.status() != PaymentStatus.PENDING) {
            throw new BusinessException(ErrorCode.PAYMENT_INVALID_STATE);
        }
        if (!"MOCK".equals(order.paymentMethod()) || "CANCELLED".equals(order.status())) {
            throw new BusinessException(ErrorCode.PAYMENT_INVALID_STATE);
        }

        String rawPayload = serialize(Map.of("source", "MOCK", "result", result.name()));
        if (!payments.recordResult(paymentId, result, rawPayload)
                || !payments.updateOrderPaymentStatus(order.id(), MOCK_ORDER_METHOD,
                result == Result.SUCCESS ? "PAID" : "FAILED")) {
            throw new BusinessException(ErrorCode.SYS_CONCURRENCY_CONFLICT);
        }
    }

    @Transactional
    public VnPayIpnResponse processVnPayIpn(Map<String, String> parameters) {
        if (!hasVnPayCredentials() || !vnPayGateway.verify(parameters)
                || !properties.vnpay().tmnCode().equals(parameters.get("vnp_TmnCode"))) {
            return ipn("97", "Invalid signature");
        }
        String transactionRef = parameters.get("vnp_TxnRef");
        String amountValue = parameters.get("vnp_Amount");
        if (!StringUtils.hasText(transactionRef) || !StringUtils.hasText(amountValue)
                || !StringUtils.hasText(parameters.get("vnp_ResponseCode"))
                || !StringUtils.hasText(parameters.get("vnp_TransactionStatus"))) {
            return ipn("99", "Missing required transaction data");
        }

        PaymentRepository.PaymentRow payment = payments.findByTransactionRef(transactionRef).orElse(null);
        if (payment == null || payment.provider() != Provider.VNPAY_SANDBOX) {
            return ipn("01", "Order not found");
        }
        OrderRow order = orders.findById(payment.orderId(), null, true).orElse(null);
        if (order == null) {
            return ipn("01", "Order not found");
        }
        PaymentRepository.PaymentRow locked = payments.findByTransactionRefForUpdate(transactionRef).orElse(null);
        if (locked == null) {
            return ipn("01", "Order not found");
        }

        long callbackAmount;
        try {
            callbackAmount = Long.parseLong(amountValue);
            if (paymentAmountInMinorUnit(locked.amount()) != callbackAmount) {
                return ipn("04", "Invalid amount");
            }
        } catch (NumberFormatException | ArithmeticException ex) {
            return ipn("04", "Invalid amount");
        }
        if (locked.status() != PaymentStatus.PENDING) {
            return ipn("02", "Order already confirmed");
        }
        if (!VNPAY_ORDER_METHOD.equals(order.paymentMethod()) || "CANCELLED".equals(order.status())) {
            return ipn("02", "Order already closed");
        }

        Result result = "00".equals(parameters.get("vnp_ResponseCode"))
                && "00".equals(parameters.get("vnp_TransactionStatus")) ? Result.SUCCESS : Result.FAILED;
        String rawPayload = serialize(parameters);
        if (!payments.recordResult(locked.id(), result, rawPayload)
                || !payments.updateOrderPaymentStatus(order.id(), VNPAY_ORDER_METHOD,
                result == Result.SUCCESS ? "PAID" : "FAILED")) {
            throw new BusinessException(ErrorCode.SYS_CONCURRENCY_CONFLICT);
        }
        return ipn("00", "Success");
    }

    @Transactional(readOnly = true)
    public PaymentReturnInfo inspectVnPayReturn(Map<String, String> parameters) {
        requireVnPayConfiguration();
        if (!vnPayGateway.verify(parameters)
                || !properties.vnpay().tmnCode().equals(parameters.get("vnp_TmnCode"))) {
            throw new BusinessException(ErrorCode.PAYMENT_INVALID_SIGNATURE);
        }
        String transactionRef = parameters.get("vnp_TxnRef");
        String amountValue = parameters.get("vnp_Amount");
        if (!StringUtils.hasText(transactionRef) || !StringUtils.hasText(amountValue)
                || !StringUtils.hasText(parameters.get("vnp_ResponseCode"))) {
            throw new BusinessException(ErrorCode.PAYMENT_INVALID_SIGNATURE);
        }
        PaymentRepository.PaymentRow payment = payments.findByTransactionRef(transactionRef)
                .filter(row -> row.provider() == Provider.VNPAY_SANDBOX)
                .orElseThrow(() -> new BusinessException(ErrorCode.PAYMENT_NOT_FOUND));
        try {
            if (paymentAmountInMinorUnit(payment.amount()) != Long.parseLong(amountValue)) {
                throw new BusinessException(ErrorCode.PAYMENT_INVALID_STATE,
                        "Số tiền trả về không khớp payment attempt", null);
            }
        } catch (NumberFormatException | ArithmeticException ex) {
            throw new BusinessException(ErrorCode.PAYMENT_INVALID_STATE,
                    "Số tiền trả về không hợp lệ", null);
        }
        OrderRow order = orders.findById(payment.orderId(), null, false)
                .orElseThrow(() -> new BusinessException(ErrorCode.ORDER_NOT_FOUND));
        return new PaymentReturnInfo(order.id(), order.paymentStatus());
    }

    @Transactional
    public void failPendingAttempts(long orderId) {
        payments.failPendingAttempts(orderId);
    }

    @Transactional
    public void confirmCodCollection(long orderId) {
        payments.markCodCollected(orderId);
    }

    private Provider resolveProvider(Provider requested) {
        if (requested == Provider.VNPAY_SANDBOX && (!vnPayEnabled() || !hasVnPayConfiguration())) {
            if (mockAvailable()) {
                return Provider.MOCK_GATEWAY;
            }
            throw new BusinessException(ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
                    "Cổng thanh toán VNPay Sandbox hiện không khả dụng", null);
        }
        if (requested == Provider.MOCK_GATEWAY && !mockAvailable()) {
            throw new BusinessException(ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE);
        }
        return requested;
    }

    private boolean mockAvailable() {
        return properties.mockEnabled()
                && environment.acceptsProfiles(Profiles.of("!prod & !production & (dev | test | uat)"));
    }

    private void requireVnPayConfiguration() {
        if (!hasVnPayConfiguration()) {
            throw new BusinessException(ErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
                    "Thiếu cấu hình kết nối VNPay Sandbox", null);
        }
    }

    private boolean hasVnPayConfiguration() {
        return hasVnPayCredentials() && StringUtils.hasText(properties.frontendResultUrl());
    }

    private boolean hasVnPayCredentials() {
        PaymentProperties.VnPay config = properties.vnpay();
        return config != null && StringUtils.hasText(config.paymentUrl())
                && StringUtils.hasText(config.tmnCode()) && StringUtils.hasText(config.hashSecret())
                && StringUtils.hasText(config.returnUrl()) && StringUtils.hasText(config.ipnUrl())
                && config.expireMinutes() > 0;
    }

    private boolean vnPayEnabled() {
        return properties.vnpay() != null && properties.vnpay().enabled();
    }

    private User customer(String clerkUserId) {
        User user = accounts.loadOrProvision(clerkUserId);
        if (user.getStatus() == User.Status.LOCKED) {
            throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        }
        if (user.getRole() != User.Role.CUSTOMER) {
            throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        }
        return user;
    }

    private PaymentAttemptResponse response(PaymentRepository.PaymentRow payment, String redirectUrl) {
        return new PaymentAttemptResponse(payment.id(), payment.transactionRef(),
                payment.provider(), payment.status().name(), redirectUrl);
    }

    private String orderMethod(Provider provider) {
        return switch (provider) {
            case VNPAY_SANDBOX -> VNPAY_ORDER_METHOD;
            case MOCK_GATEWAY -> MOCK_ORDER_METHOD;
            case COD -> COD_ORDER_METHOD;
        };
    }

    private long paymentAmountInMinorUnit(BigDecimal amount) {
        return amount.movePointRight(2).longValueExact();
    }

    private String serialize(Map<String, String> payload) {
        try {
            return objectMapper.writeValueAsString(payload);
        } catch (JsonProcessingException ex) {
            throw new BusinessException(ErrorCode.SYS_INTERNAL_ERROR);
        }
    }

    private static VnPayIpnResponse ipn(String code, String message) {
        return new VnPayIpnResponse(code, message);
    }
}
