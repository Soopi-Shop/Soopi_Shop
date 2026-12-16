package vn.soopishop.order;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import vn.soopishop.common.BusinessException;
import vn.soopishop.order.OrderDtos.Status;
import vn.soopishop.payment.PaymentService;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.mock;

class OrderServiceTest {

    private OrderRepository orders;
    private UserAccountService accounts;
    private PaymentService payments;
    private OrderService service;

    @BeforeEach
    void setUp() {
        orders = mock(OrderRepository.class);
        accounts = mock(UserAccountService.class);
        payments = mock(PaymentService.class);
        service = new OrderService(orders, accounts, payments);
    }

    @Test
    void customerCannotReadAnotherUsersOrder() {
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(user(11L, User.Role.CUSTOMER));
        when(orders.findById(90L, 11L, false)).thenReturn(Optional.empty());

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.customerOrder("clerk-customer", 90L));

        assertEquals("ORDER_NOT_FOUND", error.code().name());
        verify(orders, never()).findItems(90L);
    }

    @Test
    void customerCancellationRestocksOnceAndRefundsPaidMockOrder() {
        User customer = user(11L, User.Role.CUSTOMER);
        OrderRepository.OrderRow pending = order(90L, 11L, 8L, "PENDING", "PAID");
        OrderRepository.OrderRow cancelled = order(90L, 11L, "CANCELLED", "REFUNDED");
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(customer);
        when(orders.findById(90L, 11L, true)).thenReturn(Optional.of(pending));
        when(orders.findById(90L, 11L, false)).thenReturn(Optional.of(cancelled));
        when(orders.findItems(90L)).thenReturn(List.of(item(300L, 2)));
        when(orders.lockVariantForRestock(300L))
                .thenReturn(new OrderRepository.VariantLockRow(2L, true, 4));
        when(orders.lockProductStatus(2L)).thenReturn("ACTIVE");
        when(orders.findHistory(90L)).thenReturn(List.of());

        OrderDtos.OrderDetail result = service.cancelCustomerOrder("clerk-customer", 90L, "Khách đổi ý");

        assertEquals(Status.CANCELLED, result.status());
        verify(orders).updateStatus(90L, "PENDING", "CANCELLED", "Khách đổi ý");
        verify(orders).addHistory(90L, "PENDING", "CANCELLED", 11L, "Khách đổi ý");
        verify(orders).updateStock(300L, 6);
        verify(orders).addInventoryTransaction(300L, 90L, 4, 2, 6, 11L, "Khách đổi ý");
        verify(orders).restoreVoucherUsage(8L);
        verify(orders).markPaidPaymentsRefunded(90L);
        verify(orders).markOrderPaymentRefunded(90L);
        verify(payments).failPendingAttempts(90L);
    }

    @Test
    void customerCannotCancelAfterOrderIsConfirmed() {
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(user(11L, User.Role.CUSTOMER));
        when(orders.findById(90L, 11L, true)).thenReturn(Optional.of(order(90L, 11L, "CONFIRMED", "UNPAID")));

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.cancelCustomerOrder("clerk-customer", 90L, "Không còn nhu cầu"));

        assertEquals("ORDER_CANCELLATION_NOT_ALLOWED", error.code().name());
        verify(orders, never()).updateStatus(90L, "CONFIRMED", "CANCELLED", "Không còn nhu cầu");
    }

    @Test
    void staffCannotSkipLifecycleState() {
        when(accounts.loadOrProvision("clerk-staff")).thenReturn(user(20L, User.Role.STAFF));
        when(orders.findById(90L, null, true)).thenReturn(Optional.of(order(90L, 11L, "PENDING", "UNPAID")));

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.transition("clerk-staff", 90L, Status.SHIPPING, "Skip"));

        assertEquals("ORDER_INVALID_TRANSITION", error.code().name());
        verify(orders, never()).updateStatus(90L, "PENDING", "SHIPPING", null);
    }

    @Test
    void staffCanAdvanceOneLifecycleState() {
        User staff = user(20L, User.Role.STAFF);
        when(accounts.loadOrProvision("clerk-staff")).thenReturn(staff);
        when(orders.findById(90L, null, true)).thenReturn(Optional.of(order(90L, 11L, "PENDING", "UNPAID")));
        when(orders.findById(90L, null, false))
                .thenReturn(Optional.of(order(90L, 11L, "CONFIRMED", "UNPAID")));
        when(orders.findItems(90L)).thenReturn(List.of());
        when(orders.findHistory(90L)).thenReturn(List.of());

        OrderDtos.OrderDetail result = service.transition("clerk-staff", 90L, Status.CONFIRMED, "Đã xác nhận");

        assertEquals(Status.CONFIRMED, result.status());
        verify(orders).updateStatus(90L, "PENDING", "CONFIRMED", null);
        verify(orders).addHistory(90L, "PENDING", "CONFIRMED", 20L, "Đã xác nhận");
    }

    @Test
    void completingCodOrderRecordsCollectionInSameTransition() {
        when(accounts.loadOrProvision("clerk-staff")).thenReturn(user(20L, User.Role.STAFF));
        when(orders.findById(90L, null, true))
                .thenReturn(Optional.of(orderWithMethod(90L, 11L, "COD", "SHIPPING", "UNPAID")));
        when(orders.findById(90L, null, false))
                .thenReturn(Optional.of(orderWithMethod(90L, 11L, "COD", "COMPLETED", "PAID")));
        when(orders.findItems(90L)).thenReturn(List.of());
        when(orders.findHistory(90L)).thenReturn(List.of());

        OrderDtos.OrderDetail result = service.transition("clerk-staff", 90L, Status.COMPLETED, null);

        assertEquals(Status.COMPLETED, result.status());
        verify(payments).confirmCodCollection(90L);
        verify(orders).updateStatus(90L, "SHIPPING", "COMPLETED", null);
    }

    @Test
    void staffCancellationUsesSameAtomicRestockFlow() {
        User staff = user(20L, User.Role.STAFF);
        when(accounts.loadOrProvision("clerk-staff")).thenReturn(staff);
        when(orders.findById(90L, null, true)).thenReturn(Optional.of(order(90L, 11L, "SHIPPING", "UNPAID")));
        when(orders.findById(90L, null, false))
                .thenReturn(Optional.of(order(90L, 11L, "CANCELLED", "UNPAID")));
        when(orders.findItems(90L)).thenReturn(List.of(item(300L, 1)));
        when(orders.lockVariantForRestock(300L))
                .thenReturn(new OrderRepository.VariantLockRow(2L, true, 0));
        when(orders.lockProductStatus(2L)).thenReturn("OUT_OF_STOCK");
        when(orders.findHistory(90L)).thenReturn(List.of());

        OrderDtos.OrderDetail result = service.transition("clerk-staff", 90L, Status.CANCELLED, "Hàng lỗi");

        assertEquals(Status.CANCELLED, result.status());
        verify(orders).updateStock(300L, 1);
        verify(orders).addInventoryTransaction(300L, 90L, 0, 1, 1, 20L, "Hàng lỗi");
        verify(orders).reopenProductIfOutOfStock(2L);
        verify(payments).failPendingAttempts(90L);
        verify(orders).markOrderPaymentFailed(90L);
        verify(orders, never()).restoreVoucherUsage(8L);
    }

    @Test
    void terminalStatusesCannotTransitionAndLockedUserIsRejected() {
        when(accounts.loadOrProvision("clerk-staff")).thenReturn(user(20L, User.Role.STAFF));
        when(orders.findById(90L, null, true)).thenReturn(Optional.of(order(90L, 11L, "COMPLETED", "PAID")));
        BusinessException terminal = assertThrows(BusinessException.class,
                () -> service.transition("clerk-staff", 90L, Status.CANCELLED, "Try cancel"));
        assertEquals("ORDER_INVALID_TRANSITION", terminal.code().name());

        User locked = user(21L, User.Role.STAFF);
        locked.setStatus(User.Status.LOCKED);
        when(accounts.loadOrProvision("clerk-locked")).thenReturn(locked);
        BusinessException lockedError = assertThrows(BusinessException.class,
                () -> service.adminOrders("clerk-locked", null, null, 0, 20));
        assertEquals("AUTH_ACCOUNT_LOCKED", lockedError.code().name());
    }

    @Test
    void rejectsPageSizesAboveLimit() {
        when(accounts.loadOrProvision("clerk-customer")).thenReturn(user(11L, User.Role.CUSTOMER));

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.customerOrders("clerk-customer", null, 0, 101));

        assertEquals("VALIDATION_ERROR", error.code().name());
        verify(orders, never()).count(11L, null);
    }

    private static User user(long id, User.Role role) {
        User user = new User();
        user.setId(id);
        user.setRole(role);
        user.setStatus(User.Status.ACTIVE);
        return user;
    }

    private static OrderRepository.OrderRow order(long id, long userId, String status, String paymentStatus) {
        return order(id, userId, null, status, paymentStatus);
    }

    private static OrderRepository.OrderRow order(long id, long userId, Long voucherId,
                                                  String status, String paymentStatus) {
        return orderWithMethod(id, userId, voucherId, "MOCK", status, paymentStatus);
    }

    private static OrderRepository.OrderRow orderWithMethod(long id, long userId, String paymentMethod,
                                                            String status, String paymentStatus) {
        return orderWithMethod(id, userId, null, paymentMethod, status, paymentStatus);
    }

    private static OrderRepository.OrderRow orderWithMethod(long id, long userId, Long voucherId,
                                                            String paymentMethod, String status,
                                                            String paymentStatus) {
        OffsetDateTime now = OffsetDateTime.now();
        return new OrderRepository.OrderRow(id, userId, voucherId, "ORD-TEST", status, paymentMethod, paymentStatus,
                "Customer", "0900000000", "Address", null, BigDecimal.TEN, BigDecimal.ZERO,
                BigDecimal.ZERO, BigDecimal.TEN, null, now, now);
    }

    private static OrderRepository.ItemRow item(long variantId, int quantity) {
        return new OrderRepository.ItemRow(1L, 2L, variantId, "Product", "Variant", "SKU-1",
                BigDecimal.TEN, BigDecimal.TEN, quantity, BigDecimal.TEN.multiply(BigDecimal.valueOf(quantity)));
    }
}
