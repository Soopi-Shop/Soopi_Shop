package vn.soopishop.payment;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import vn.soopishop.common.BusinessException;
import vn.soopishop.order.OrderRepository;
import vn.soopishop.payment.PaymentDtos.CreatePaymentRequest;
import vn.soopishop.payment.PaymentDtos.PaymentAttemptResponse;
import vn.soopishop.payment.PaymentDtos.PaymentStatus;
import vn.soopishop.payment.PaymentDtos.Provider;
import vn.soopishop.payment.PaymentDtos.Result;
import vn.soopishop.payment.PaymentDtos.VnPayIpnResponse;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PaymentServiceTest {

    private static final String HASH_SECRET = "test-hash-secret";
    private OrderRepository orders;
    private PaymentRepository payments;
    private UserAccountService accounts;
    private PaymentProperties properties;
    private MockEnvironment environment;
    private PaymentService service;

    @BeforeEach
    void setUp() {
        orders = mock(OrderRepository.class);
        payments = mock(PaymentRepository.class);
        accounts = mock(UserAccountService.class);
        environment = new MockEnvironment();
        environment.setActiveProfiles("dev");
        configure(true, true);
    }

    @Test
    void createsSignedVnPayAttemptForOwnedPendingOrder() {
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(user(User.Role.CUSTOMER));
        when(orders.findById(90L, 11L, true)).thenReturn(Optional.of(order("PENDING", "UNPAID", "COD")));
        when(payments.latestForOrder(90L)).thenReturn(Optional.empty());
        when(payments.createAttempt(eq(90L), eq(Provider.VNPAY_SANDBOX),
                anyString(), eq(new BigDecimal("10000.00"))))
                .thenReturn(41L);

        PaymentAttemptResponse result = service.createAttempt("clerk-customer", 90L,
                new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1");

        assertEquals(41L, result.paymentId());
        assertEquals(Provider.VNPAY_SANDBOX, result.provider());
        assertTrue(result.redirectUrl().startsWith("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?"));
        assertTrue(result.redirectUrl().contains("vnp_Amount=1000000"));
        assertEquals(128, result.redirectUrl().split("vnp_SecureHash=")[1].length());
        verify(payments).setOrderPaymentMethod(90L, "SANDBOX");
    }

    @Test
    void fallsBackToMockWhenSandboxIsDisabledInDev() {
        configure(false, true);
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(user(User.Role.CUSTOMER));
        when(orders.findById(90L, 11L, true)).thenReturn(Optional.of(order("PENDING", "UNPAID", "COD")));
        when(payments.latestForOrder(90L)).thenReturn(Optional.empty());
        when(payments.createAttempt(eq(90L), eq(Provider.MOCK_GATEWAY), anyString(),
                eq(new BigDecimal("10000.00")))).thenReturn(42L);

        PaymentAttemptResponse result = service.createAttempt("clerk-customer", 90L,
                new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1");

        assertEquals(Provider.MOCK_GATEWAY, result.provider());
        assertNull(result.redirectUrl());
        verify(payments).setOrderPaymentMethod(90L, "MOCK");
    }

    @Test
    void repeatedInitiationReusesPendingAttempt() {
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(user(User.Role.CUSTOMER));
        when(orders.findById(90L, 11L, true)).thenReturn(Optional.of(order("PENDING", "UNPAID", "SANDBOX")));
        when(payments.latestForOrder(90L)).thenReturn(Optional.of(
                new PaymentRepository.PaymentRow(41L, 90L, Provider.VNPAY_SANDBOX,
                        "existing-transaction", new BigDecimal("10000.00"), PaymentStatus.PENDING)));

        PaymentAttemptResponse result = service.createAttempt("clerk-customer", 90L,
                new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1");

        assertEquals(41L, result.paymentId());
        assertEquals("existing-transaction", result.transactionRef());
        assertTrue(result.redirectUrl().contains("vnp_TxnRef=existing-transaction"));
        verify(payments, never()).createAttempt(anyLong(), any(), anyString(), any());
    }

    @Test
    void productionCannotCreateMockPayment() {
        environment.setActiveProfiles("prod", "dev");
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(user(User.Role.CUSTOMER));
        when(orders.findById(90L, 11L, true)).thenReturn(Optional.of(order("PENDING", "UNPAID", "COD")));

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.createAttempt("clerk-customer", 90L,
                        new CreatePaymentRequest(Provider.MOCK_GATEWAY), "127.0.0.1"));

        assertEquals("PAYMENT_PROVIDER_UNAVAILABLE", error.code().name());
        verify(payments, never()).createAttempt(anyLong(), any(), anyString(), any());
    }

    @Test
    void mockSuccessUpdatesPaymentAndOrder() {
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(user(User.Role.CUSTOMER));
        when(payments.findById(41L)).thenReturn(Optional.of(
                new PaymentRepository.PaymentRow(41L, 90L, Provider.MOCK_GATEWAY,
                        "mock-transaction", new BigDecimal("10000.00"), PaymentStatus.PENDING)));
        when(orders.findById(90L, 11L, true)).thenReturn(Optional.of(order("PENDING", "UNPAID", "MOCK")));
        when(payments.findByIdForUpdate(41L)).thenReturn(Optional.of(
                new PaymentRepository.PaymentRow(41L, 90L, Provider.MOCK_GATEWAY,
                        "mock-transaction", new BigDecimal("10000.00"), PaymentStatus.PENDING)));
        when(payments.recordResult(eq(41L), eq(Result.SUCCESS), anyString())).thenReturn(true);
        when(payments.updateOrderPaymentStatus(90L, "MOCK", "PAID")).thenReturn(true);

        service.completeMockAttempt("clerk-customer", 41L, Result.SUCCESS);

        verify(payments).recordResult(eq(41L), eq(Result.SUCCESS), anyString());
        verify(payments).updateOrderPaymentStatus(90L, "MOCK", "PAID");
    }

    @Test
    void rejectsPaymentForOrderNotOwnedByCustomer() {
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(user(User.Role.CUSTOMER));
        when(orders.findById(90L, 11L, true)).thenReturn(Optional.empty());

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.createAttempt("clerk-customer", 90L,
                        new CreatePaymentRequest(Provider.COD), "127.0.0.1"));

        assertEquals("ORDER_NOT_FOUND", error.code().name());
        verify(payments, never()).createAttempt(anyLong(), any(), anyString(), any());
    }

    @Test
    void verifiedIpnUpdatesPaymentAndOrderAndDuplicateIsIdempotent() {
        Map<String, String> callback = callback("1000000", "00", "00");
        when(payments.findByTransactionRef("txn-1"))
                .thenReturn(Optional.of(payment(PaymentStatus.PENDING)));
        when(orders.findById(90L, null, true))
                .thenReturn(Optional.of(order("PENDING", "UNPAID", "SANDBOX")));
        when(payments.findByTransactionRefForUpdate("txn-1"))
                .thenReturn(Optional.of(payment(PaymentStatus.PENDING)))
                .thenReturn(Optional.of(payment(PaymentStatus.SUCCESS)));
        when(payments.recordResult(eq(7L), eq(Result.SUCCESS), anyString())).thenReturn(true);
        when(payments.updateOrderPaymentStatus(90L, "SANDBOX", "PAID")).thenReturn(true);

        VnPayIpnResponse first = service.processVnPayIpn(callback);
        VnPayIpnResponse duplicate = service.processVnPayIpn(callback);

        assertEquals("00", first.rspCode());
        assertEquals("02", duplicate.rspCode());
        verify(payments).recordResult(eq(7L), eq(Result.SUCCESS), anyString());
        verify(payments).updateOrderPaymentStatus(90L, "SANDBOX", "PAID");
    }

    @Test
    void invalidSignatureAndAmountDoNotChangePaymentState() {
        Map<String, String> invalidSignature = callback("1000000", "00", "00");
        invalidSignature.put("vnp_Amount", "1");

        assertEquals("97", service.processVnPayIpn(invalidSignature).rspCode());

        Map<String, String> invalidAmount = callback("1", "00", "00");
        when(payments.findByTransactionRef("txn-1"))
                .thenReturn(Optional.of(payment(PaymentStatus.PENDING)));
        when(orders.findById(90L, null, true))
                .thenReturn(Optional.of(order("PENDING", "UNPAID", "SANDBOX")));
        when(payments.findByTransactionRefForUpdate("txn-1"))
                .thenReturn(Optional.of(payment(PaymentStatus.PENDING)));

        assertEquals("04", service.processVnPayIpn(invalidAmount).rspCode());
        verify(payments, never()).recordResult(anyLong(), any(), anyString());
    }

    @Test
    void failedIpnUpdatesPaymentAndOrderAsFailed() {
        Map<String, String> callback = callback("1000000", "24", "24");
        when(payments.findByTransactionRef("txn-1"))
                .thenReturn(Optional.of(payment(PaymentStatus.PENDING)));
        when(orders.findById(90L, null, true))
                .thenReturn(Optional.of(order("PENDING", "UNPAID", "SANDBOX")));
        when(payments.findByTransactionRefForUpdate("txn-1"))
                .thenReturn(Optional.of(payment(PaymentStatus.PENDING)));
        when(payments.recordResult(eq(7L), eq(Result.FAILED), anyString())).thenReturn(true);
        when(payments.updateOrderPaymentStatus(90L, "SANDBOX", "FAILED")).thenReturn(true);

        VnPayIpnResponse response = service.processVnPayIpn(callback);

        assertEquals("00", response.rspCode());
        verify(payments).recordResult(eq(7L), eq(Result.FAILED), anyString());
        verify(payments).updateOrderPaymentStatus(90L, "SANDBOX", "FAILED");
    }

    @Test
    void fallsBackToMockWhenVnPayConfigurationIsIncompleteInDev() {
        PaymentProperties.VnPay incomplete = new PaymentProperties.VnPay(true,
                "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html", "", "", "", "", 15);
        properties = new PaymentProperties(true, "", incomplete);
        service = new PaymentService(orders, payments, accounts, properties,
                new VnPayGateway(properties), new ObjectMapper(), environment);
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(user(User.Role.CUSTOMER));
        when(orders.findById(90L, 11L, true)).thenReturn(Optional.of(order("PENDING", "UNPAID", "SANDBOX")));
        when(payments.latestForOrder(90L)).thenReturn(Optional.empty());
        when(payments.createAttempt(eq(90L), eq(Provider.MOCK_GATEWAY), anyString(),
                eq(new BigDecimal("10000.00")))).thenReturn(55L);

        PaymentAttemptResponse result = service.createAttempt("clerk-customer", 90L,
                new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1");

        assertEquals(Provider.MOCK_GATEWAY, result.provider());
        assertNull(result.redirectUrl());
        verify(payments).setOrderPaymentMethod(90L, "MOCK");
    }

    @Test
    void switchingPendingSandboxAttemptToCodFailsOldAttemptAndCreatesCod() {
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(user(User.Role.CUSTOMER));
        when(orders.findById(90L, 11L, true)).thenReturn(Optional.of(order("PENDING", "UNPAID", "SANDBOX")));
        when(payments.latestForOrder(90L)).thenReturn(Optional.of(
                new PaymentRepository.PaymentRow(41L, 90L, Provider.VNPAY_SANDBOX,
                        "abandoned-txn", new BigDecimal("10000.00"), PaymentStatus.PENDING)));
        when(payments.createAttempt(eq(90L), eq(Provider.COD), anyString(),
                eq(new BigDecimal("10000.00")))).thenReturn(42L);

        PaymentAttemptResponse result = service.createAttempt("clerk-customer", 90L,
                new CreatePaymentRequest(Provider.COD), "127.0.0.1");

        assertEquals(42L, result.paymentId());
        assertEquals(Provider.COD, result.provider());
        verify(payments).failPendingAttempts(90L);
        verify(payments).setOrderPaymentMethod(90L, "COD");
    }

    @Test
    void lockedCustomerCannotCreatePaymentAttempt() {
        User locked = user(User.Role.CUSTOMER);
        locked.setStatus(User.Status.LOCKED);
        when(accounts.loadOrProvision("clerk-locked")).thenReturn(locked);

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.createAttempt("clerk-locked", 90L,
                        new CreatePaymentRequest(Provider.VNPAY_SANDBOX), "127.0.0.1"));

        assertEquals("AUTH_ACCOUNT_LOCKED", error.code().name());
        verify(payments, never()).createAttempt(anyLong(), any(), anyString(), any());
    }

    private void configure(boolean vnPayEnabled, boolean mockEnabled) {
        PaymentProperties.VnPay vnPay = new PaymentProperties.VnPay(vnPayEnabled,
                "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html", "TEST1234", HASH_SECRET,
                "https://api.example.test/api/v1/payments/vnpay/return",
                "https://api.example.test/api/v1/payments/vnpay/ipn", 15);
        properties = new PaymentProperties(mockEnabled, "https://shop.example.test/payment/result", vnPay);
        service = new PaymentService(orders, payments, accounts, properties,
                new VnPayGateway(properties), new ObjectMapper(), environment);
    }

    private Map<String, String> callback(String amount, String responseCode, String transactionStatus) {
        Map<String, String> parameters = new LinkedHashMap<>();
        parameters.put("vnp_TmnCode", "TEST1234");
        parameters.put("vnp_TxnRef", "txn-1");
        parameters.put("vnp_Amount", amount);
        parameters.put("vnp_ResponseCode", responseCode);
        parameters.put("vnp_TransactionStatus", transactionStatus);
        parameters.put("vnp_SecureHash", VnPaySignature.sign(parameters, HASH_SECRET));
        return parameters;
    }

    private static PaymentRepository.PaymentRow payment(PaymentStatus status) {
        return new PaymentRepository.PaymentRow(7L, 90L, Provider.VNPAY_SANDBOX, "txn-1",
                new BigDecimal("10000.00"), status);
    }

    private static OrderRepository.OrderRow order(String status, String paymentStatus, String method) {
        OffsetDateTime now = OffsetDateTime.now();
        return new OrderRepository.OrderRow(90L, 11L, null, "ORD-90", status, method, paymentStatus,
                "Customer", "0900000000", "Address", null, new BigDecimal("10000.00"),
                BigDecimal.ZERO, BigDecimal.ZERO, new BigDecimal("10000.00"), null, now, now);
    }

    private static User user(User.Role role) {
        User user = new User();
        user.setId(11L);
        user.setRole(role);
        user.setStatus(User.Status.ACTIVE);
        return user;
    }
}
