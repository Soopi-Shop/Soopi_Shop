package vn.soopishop.order;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.order.OrderDtos.AdminOrderPage;
import vn.soopishop.order.OrderDtos.AdminOrderSummary;
import vn.soopishop.order.OrderDtos.OrderDetail;
import vn.soopishop.order.OrderDtos.OrderItemResponse;
import vn.soopishop.order.OrderDtos.OrderPage;
import vn.soopishop.order.OrderDtos.OrderSummary;
import vn.soopishop.order.OrderDtos.Status;
import vn.soopishop.order.OrderDtos.StatusHistoryResponse;
import vn.soopishop.payment.PaymentService;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

@Service
public class OrderService {

    private static final int MAX_PAGE_SIZE = 100;
    private static final Map<Status, Set<Status>> TRANSITIONS = Map.of(
            Status.PENDING, Set.of(Status.CONFIRMED, Status.CANCELLED),
            Status.CONFIRMED, Set.of(Status.PROCESSING, Status.CANCELLED),
            Status.PROCESSING, Set.of(Status.SHIPPING, Status.CANCELLED),
            Status.SHIPPING, Set.of(Status.COMPLETED, Status.CANCELLED),
            Status.COMPLETED, Set.of(),
            Status.CANCELLED, Set.of()
    );

    private final OrderRepository orders;
    private final UserAccountService accounts;
    private final PaymentService payments;

    public OrderService(OrderRepository orders, UserAccountService accounts, PaymentService payments) {
        this.orders = orders;
        this.accounts = accounts;
        this.payments = payments;
    }

    @Transactional(readOnly = true)
    public OrderPage customerOrders(String clerkUserId, String statusFilter, int page, int size) {
        User user = customer(clerkUserId);
        return list(user.getId(), statusFilter, page, size);
    }

    @Transactional(readOnly = true)
    public OrderDetail customerOrder(String clerkUserId, long orderId) {
        User user = customer(clerkUserId);
        return detail(orders.findById(orderId, user.getId(), false)
                .orElseThrow(OrderService::orderNotFound));
    }

    @Transactional(readOnly = true)
    public AdminOrderPage adminOrders(String clerkUserId, String statusFilter, String query, int page, int size) {
        operator(clerkUserId);
        if (page < 0 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Tham số phân trang không hợp lệ", null);
        }
        String status = parseStatus(statusFilter);
        String cleanQuery = query == null || query.isBlank() ? null : query.trim();
        long offset = (long) page * size;
        long total = orders.countAdminOrders(status, cleanQuery);
        List<AdminOrderSummary> items = total == 0 ? List.of() : orders.findAdminOrders(status, cleanQuery, size, offset);
        int pages = total == 0 ? 0 : (int) Math.ceil((double) total / size);
        return new AdminOrderPage(items, page, size, total, pages);
    }

    @Transactional(readOnly = true)
    public OrderDetail adminOrder(String clerkUserId, long orderId) {
        operator(clerkUserId);
        return detail(orders.findById(orderId, null, false)
                .orElseThrow(OrderService::orderNotFound));
    }

    @Transactional
    public OrderDetail cancelCustomerOrder(String clerkUserId, long orderId, String reason) {
        User actor = customer(clerkUserId);
        String normalizedReason = validateReason(reason);
        OrderRepository.OrderRow order = orders.findById(orderId, actor.getId(), true)
                .orElseThrow(OrderService::orderNotFound);
        if (!Status.PENDING.name().equals(order.status())) {
            throw new BusinessException(ErrorCode.ORDER_CANCELLATION_NOT_ALLOWED);
        }
        cancel(order, actor.getId(), normalizedReason);
        return detail(orders.findById(orderId, actor.getId(), false).orElseThrow(OrderService::orderNotFound));
    }

    @Transactional
    public OrderDetail transition(String clerkUserId, long orderId, Status nextStatus, String note) {
        User actor = operator(clerkUserId);
        if (nextStatus == null) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Trạng thái mới không được để trống", null);
        }
        OrderRepository.OrderRow order = orders.findById(orderId, null, true)
                .orElseThrow(OrderService::orderNotFound);
        Status current = Status.valueOf(order.status());
        if (!TRANSITIONS.get(current).contains(nextStatus)) {
            throw new BusinessException(ErrorCode.ORDER_INVALID_TRANSITION);
        }
        if (nextStatus == Status.CANCELLED) {
            cancel(order, actor.getId(), validateReason(note));
        } else {
            if (nextStatus == Status.COMPLETED && "COD".equals(order.paymentMethod())
                    && !"PAID".equals(order.paymentStatus())) {
                payments.confirmCodCollection(order.id());
            }
            orders.updateStatus(order.id(), current.name(), nextStatus.name(), null);
            orders.addHistory(order.id(), current.name(), nextStatus.name(), actor.getId(), cleanNote(note));
        }
        return detail(orders.findById(orderId, null, false).orElseThrow(OrderService::orderNotFound));
    }

    private OrderPage list(Long ownerId, String statusFilter, int page, int size) {
        if (page < 0 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Tham số phân trang không hợp lệ", null);
        }
        String status = parseStatus(statusFilter);
        long offset = (long) page * size;
        long total = orders.count(ownerId, status);
        List<OrderSummary> items = orders.findPage(ownerId, status, size, offset);
        int pages = total == 0 ? 0 : (int) Math.ceil((double) total / size);
        return new OrderPage(items, page, size, total, pages);
    }

    private OrderDetail detail(OrderRepository.OrderRow order) {
        List<OrderItemResponse> items = orders.findItems(order.id()).stream()
                .map(item -> new OrderItemResponse(item.id(), item.productId(), item.variantId(),
                        item.productName(), item.variantName(), item.sku(), item.listPrice(),
                        item.unitPrice(), item.quantity(), item.lineSubtotal()))
                .toList();
        List<StatusHistoryResponse> history = orders.findHistory(order.id()).stream()
                .map(entry -> new StatusHistoryResponse(
                        entry.fromStatus() == null ? null : Status.valueOf(entry.fromStatus()),
                        Status.valueOf(entry.toStatus()), entry.changedBy(), entry.note(), entry.changedAt()))
                .toList();
        return new OrderDetail(order.id(), order.orderCode(), Status.valueOf(order.status()),
                order.paymentMethod(), order.paymentStatus(), order.recipientName(), order.recipientPhone(),
                order.shippingAddress(), order.note(), order.subtotal(), order.voucherDiscount(),
                order.shippingFee(), order.finalTotal(), order.cancelReason(), order.createdAt(),
                order.updatedAt(), items, history);
    }

    private void cancel(OrderRepository.OrderRow order, long actorId, String reason) {
        Status current = Status.valueOf(order.status());
        if (!TRANSITIONS.get(current).contains(Status.CANCELLED)) {
            throw new BusinessException(ErrorCode.ORDER_CANCELLATION_NOT_ALLOWED);
        }

        payments.failPendingAttempts(order.id());
        List<OrderRepository.ItemRow> items = orders.findItems(order.id());
        Map<Long, Integer> quantitiesByVariant = new LinkedHashMap<>();
        for (OrderRepository.ItemRow item : items.stream()
                .sorted(Comparator.comparingLong(OrderRepository.ItemRow::variantId)).toList()) {
            try {
                quantitiesByVariant.merge(item.variantId(), item.quantity(), Math::addExact);
            } catch (ArithmeticException ex) {
                throw new BusinessException(ErrorCode.SYS_CONCURRENCY_CONFLICT);
            }
        }

        Map<Long, OrderRepository.VariantLockRow> lockedByVariant = new LinkedHashMap<>();
        quantitiesByVariant.keySet().forEach(variantId ->
                lockedByVariant.put(variantId, orders.lockVariantForRestock(variantId)));

        orders.updateStatus(order.id(), current.name(), Status.CANCELLED.name(), reason);
        orders.addHistory(order.id(), current.name(), Status.CANCELLED.name(), actorId, reason);
        Set<Long> productsToReopen = new TreeSet<>();
        for (Map.Entry<Long, Integer> item : quantitiesByVariant.entrySet()) {
            OrderRepository.VariantLockRow locked = lockedByVariant.get(item.getKey());
            int before = locked.stockQuantity();
            int after;
            try {
                after = Math.addExact(before, item.getValue());
            } catch (ArithmeticException ex) {
                throw new BusinessException(ErrorCode.SYS_CONCURRENCY_CONFLICT);
            }
            orders.updateStock(item.getKey(), after);
            orders.addInventoryTransaction(item.getKey(), order.id(), before, item.getValue(), after, actorId, reason);
            if (after > 0 && locked.active()) {
                productsToReopen.add(locked.productId());
            }
        }
        // Lock products strictly in product_id ASC order after product_variants(id ASC) to avoid 40P01 deadlocks.
        for (Long productId : productsToReopen) {
            if ("OUT_OF_STOCK".equals(orders.lockProductStatus(productId))) {
                orders.reopenProductIfOutOfStock(productId);
            }
        }

        Long voucherId = order.voucherId();
        if (voucherId != null) {
            orders.restoreVoucherUsage(voucherId);
        }
        if ("PAID".equals(order.paymentStatus())) {
            orders.markPaidPaymentsRefunded(order.id());
            orders.markOrderPaymentRefunded(order.id());
        } else if ("UNPAID".equals(order.paymentStatus())) {
            orders.markOrderPaymentFailed(order.id());
        }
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

    private User operator(String clerkUserId) {
        User user = accounts.loadOrProvision(clerkUserId);
        if (user.getStatus() == User.Status.LOCKED) {
            throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        }
        if (user.getRole() != User.Role.STAFF && user.getRole() != User.Role.ADMIN) {
            throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        }
        return user;
    }

    private static String parseStatus(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return Status.valueOf(value.trim().toUpperCase(Locale.ROOT)).name();
        } catch (IllegalArgumentException ex) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Trạng thái đơn hàng không hợp lệ", null);
        }
    }

    private static String validateReason(String reason) {
        if (reason == null || reason.isBlank() || reason.length() > 500) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Lý do hủy phải có từ 1 đến 500 ký tự", null);
        }
        return reason.trim();
    }

    private static String cleanNote(String note) {
        if (note == null || note.isBlank()) {
            return null;
        }
        if (note.length() > 500) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Ghi chú tối đa 500 ký tự", null);
        }
        return note.trim();
    }

    private static BusinessException orderNotFound() {
        return new BusinessException(ErrorCode.ORDER_NOT_FOUND);
    }
}
