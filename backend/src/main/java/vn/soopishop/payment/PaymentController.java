package vn.soopishop.payment;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.UriComponentsBuilder;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.payment.PaymentDtos.CreatePaymentRequest;
import vn.soopishop.payment.PaymentDtos.PaymentAttemptResponse;
import vn.soopishop.payment.PaymentDtos.PaymentReturnInfo;
import vn.soopishop.payment.PaymentDtos.VnPayIpnResponse;

import java.net.URI;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@RestController
public class PaymentController {

    private final PaymentService payments;
    private final PaymentProperties properties;

    public PaymentController(PaymentService payments, PaymentProperties properties) {
        this.payments = payments;
        this.properties = properties;
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PostMapping("/api/v1/orders/{orderId}/payments")
    public ApiResponse<PaymentAttemptResponse> createAttempt(Authentication auth, @PathVariable long orderId,
                                                              @RequestBody @jakarta.validation.Valid
                                                              CreatePaymentRequest request,
                                                              HttpServletRequest servletRequest) {
        return ApiResponse.ok("Đã tạo yêu cầu thanh toán",
                payments.createAttempt(auth.getName(), orderId, request, servletRequest.getRemoteAddr()));
    }

    @GetMapping("/api/v1/payments/vnpay/ipn")
    public ResponseEntity<VnPayIpnResponse> ipn(@RequestParam MultiValueMap<String, String> query) {
        Optional<Map<String, String>> parameters = singleValueParameters(query);
        VnPayIpnResponse response = parameters
                .map(payments::processVnPayIpn)
                .orElse(new VnPayIpnResponse("97", "Invalid request parameters"));
        return ResponseEntity.ok(response);
    }

    @GetMapping("/api/v1/payments/vnpay/return")
    public ResponseEntity<Void> paymentReturn(@RequestParam MultiValueMap<String, String> query) {
        Map<String, String> parameters = singleValueParameters(query)
                .orElseThrow(() -> new BusinessException(ErrorCode.PAYMENT_INVALID_SIGNATURE));
        PaymentReturnInfo result = payments.inspectVnPayReturn(parameters);
        URI location = UriComponentsBuilder.fromUriString(properties.frontendResultUrl())
                .queryParam("orderId", result.orderId())
                .queryParam("paymentStatus", result.paymentStatus())
                .queryParam("gatewayResponseCode", parameters.get("vnp_ResponseCode"))
                .build().encode().toUri();
        return ResponseEntity.status(HttpStatus.SEE_OTHER).location(location).build();
    }

    private Optional<Map<String, String>> singleValueParameters(MultiValueMap<String, String> query) {
        Map<String, String> parameters = new LinkedHashMap<>();
        for (Map.Entry<String, List<String>> entry : query.entrySet()) {
            if (entry.getValue().size() != 1) {
                return Optional.empty();
            }
            parameters.put(entry.getKey(), entry.getValue().get(0));
        }
        return Optional.of(parameters);
    }
}
