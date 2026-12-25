package vn.soopishop.order;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import vn.soopishop.common.BusinessException;
import vn.soopishop.order.CheckoutDtos.CheckoutRequest;
import vn.soopishop.order.CheckoutDtos.NewAddress;
import vn.soopishop.order.CheckoutDtos.PaymentMethod;
import vn.soopishop.payment.PaymentService;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CheckoutServiceTest {

    private CheckoutRepository checkout;
    private UserAccountService accounts;
    private PaymentService payments;
    private CheckoutService service;

    @BeforeEach
    void setUp() {
        checkout = mock(CheckoutRepository.class);
        accounts = mock(UserAccountService.class);
        payments = mock(PaymentService.class);
        service = new CheckoutService(checkout, accounts, payments);
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(customer(10L));
    }

    @Test
    void previewCalculatesVoucherDiscountOnApplicableCategoryOnTheServer() {
        var first = line(1L, 2L, 5L, 1L, 2, 4, 80, 100);
        var second = line(2L, 3L, 6L, 2L, 1, 3, 50, 60);
        var voucher = new CheckoutRepository.VoucherRow(7L, "SAVE", "PERCENT",
                new BigDecimal("10"), new BigDecimal("12"), new BigDecimal("100"),
                20, 2, 1, 1L, OffsetDateTime.now().minusHours(1),
                OffsetDateTime.now().plusHours(1), true);
        when(checkout.findCartLines(10L)).thenReturn(List.of(first, second));
        when(checkout.findVoucher("SAVE")).thenReturn(Optional.of(voucher));
        when(checkout.countCustomerVoucherOrders(10L, 7L)).thenReturn(0L);
        when(checkout.activeCategoryTree(1L)).thenReturn(List.of(1L));

        var result = service.preview("clerk-customer", "SAVE");

        assertMoney("210.00", result.subtotal());
        assertMoney("12.00", result.voucherDiscount());
        assertMoney("30000.00", result.shippingFee());
        assertMoney("30198.00", result.finalTotal());
    }

    @Test
    void shippingIsFreeFromTwoMillionBeforeDiscountInContextAndPreview() {
        when(checkout.findCartLines(10L)).thenReturn(List.of(line(1L, 2L, 5L, 1L, 1, 4, 1_999_999, 1_999_999)));
        assertMoney("30000", service.preview("clerk-customer", null).shippingFee());
        assertMoney("30000", service.context("clerk-customer").shippingFee());
        assertMoney("2029999", service.context("clerk-customer").finalTotal());

        when(checkout.findCartLines(10L)).thenReturn(List.of(line(1L, 2L, 5L, 1L, 1, 4, 2_000_000, 2_000_000)));
        assertMoney("0", service.preview("clerk-customer", null).shippingFee());
        assertMoney("0", service.context("clerk-customer").shippingFee());
        assertMoney("2000000", service.context("clerk-customer").finalTotal());

        when(checkout.findCartLines(10L)).thenReturn(List.of());
        assertMoney("0", service.context("clerk-customer").finalTotal());
    }

    @Test
    void insufficientStockIsReportedBeforeAnyOrderWrites() {
        when(checkout.lockCustomerCart(10L)).thenReturn(Optional.of(4L));
        when(checkout.lockCartLines(4L)).thenReturn(List.of(line(1L, 2L, 5L, 1L, 2, 1, 80, 100)));

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.createOrder("clerk-customer", request(null), "checkout-key", "a".repeat(64)));

        assertEquals("CHECKOUT_OUT_OF_STOCK", error.code().name());
        verify(checkout, never()).createOrder(anyLong(), anyString(), anyString(), any(), any(), any(),
                any(), any(), any(), any(), any(), any(), any());
        verify(checkout, never()).decrementStock(anyLong(), any(Integer.class));
    }

    @Test
    void successfulCheckoutPersistsSnapshotsAndInventoryAudit() {
        CheckoutRepository.CartLineRow line = line(1L, 2L, 5L, 1L, 2, 3, 80, 100);
        when(checkout.lockCustomerCart(10L)).thenReturn(Optional.of(4L));
        when(checkout.lockCartLines(4L)).thenReturn(List.of(line));
        when(checkout.decrementStock(2L, 2)).thenReturn(true);
        when(checkout.createOrder(eq(10L), eq("checkout-key"), eq("a".repeat(64)), eq((Long) null),
                eq("COD"), eq("Customer"), eq("0900000000"), eq("1 Main, Ward 1, District 1, HCMC"),
                eq("Note"), any(BigDecimal.class),
                any(BigDecimal.class), any(BigDecimal.class), any(BigDecimal.class))).thenReturn(31L);

        long id = service.createOrder("clerk-customer", request(null), "checkout-key", "a".repeat(64));

        assertEquals(31L, id);
        verify(checkout).addOrderItem(31L, line, new BigDecimal("160.00"));
        verify(checkout).decrementStock(2L, 2);
        verify(checkout).addInventoryDeduction(2L, 31L, 3, 2, 10L);
        verify(checkout).createCodPayment(31L, new BigDecimal("30160.00"));
        verify(checkout).clearCart(4L);
    }

    @Test
    void existingIdempotencyKeyReturnsTheOriginalOrderWithoutTouchingTheCart() {
        when(checkout.findOrderByIdempotencyKey(10L, "checkout-key"))
                .thenReturn(Optional.of(new CheckoutRepository.IdempotentOrder(31L, "a".repeat(64))));

        long id = service.createOrder("clerk-customer", request(null), "checkout-key", "a".repeat(64));

        assertEquals(31L, id);
        verify(checkout, never()).lockCustomerCart(anyLong());
    }

    @Test
    void reusingIdempotencyKeyWithDifferentRequestIsRejected() {
        when(checkout.findOrderByIdempotencyKey(10L, "checkout-key"))
                .thenReturn(Optional.of(new CheckoutRepository.IdempotentOrder(31L, "a".repeat(64))));

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.createOrder("clerk-customer", request(null), "checkout-key", "b".repeat(64)));

        assertEquals("CHECKOUT_IDEMPOTENCY_KEY_REUSED", error.code().name());
        verify(checkout, never()).lockCustomerCart(anyLong());
    }

    private static CheckoutRequest request(String voucherCode) {
        return new CheckoutRequest(null,
                new NewAddress("Customer", "0900000000", "HCMC", "District 1", "Ward 1", "1 Main"),
                PaymentMethod.COD, voucherCode, "Note");
    }

    private static CheckoutRepository.CartLineRow line(long productId, long variantId, long cartId,
                                                         long categoryId, int quantity, int stock,
                                                         int salePrice, int listPrice) {
        return new CheckoutRepository.CartLineRow(cartId, productId, variantId, categoryId,
                "Product " + productId, "Variant", "SKU-" + variantId, "ACTIVE", true,
                stock, quantity, BigDecimal.valueOf(listPrice), BigDecimal.valueOf(salePrice));
    }

    private static User customer(long id) {
        User user = new User();
        user.setId(id);
        user.setRole(User.Role.CUSTOMER);
        user.setStatus(User.Status.ACTIVE);
        return user;
    }

    private static void assertMoney(String expected, BigDecimal actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual));
    }
}
