package vn.soopishop.order;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.order.CheckoutDtos.AddressOption;
import vn.soopishop.order.CheckoutDtos.CartLine;
import vn.soopishop.order.CheckoutDtos.CheckoutContext;
import vn.soopishop.order.CheckoutDtos.CheckoutRequest;
import vn.soopishop.order.CheckoutDtos.NewAddress;
import vn.soopishop.order.CheckoutDtos.PaymentMethod;
import vn.soopishop.order.CheckoutDtos.PricePreview;
import vn.soopishop.payment.PaymentDtos.CreatePaymentRequest;
import vn.soopishop.payment.PaymentDtos.PaymentAttemptResponse;
import vn.soopishop.payment.PaymentDtos.Provider;
import vn.soopishop.payment.PaymentService;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

@Service
public class CheckoutService {

    public record PlacedOrder(long orderId, PaymentAttemptResponse paymentAttempt) {}

    private static final BigDecimal ZERO = new BigDecimal("0.00");

    private final CheckoutRepository checkout;
    private final UserAccountService accounts;
    private final PaymentService payments;

    public CheckoutService(CheckoutRepository checkout, UserAccountService accounts, PaymentService payments) {
        this.checkout = checkout;
        this.accounts = accounts;
        this.payments = payments;
    }

    @Transactional(readOnly = true)
    public CheckoutContext context(String clerkUserId) {
        User customer = customer(clerkUserId);
        List<CheckoutRepository.CartLineRow> lines = checkout.findCartLines(customer.getId());
        BigDecimal subtotal = subtotal(lines);
        BigDecimal shippingFee = lines.isEmpty() ? ZERO : ShippingFee.forSubtotal(subtotal);
        return new CheckoutContext(
                checkout.findAddresses(customer.getId()).stream().map(CheckoutService::addressOption).toList(),
                lines.stream().map(CheckoutService::cartLine).toList(),
                subtotal, shippingFee, subtotal.add(shippingFee));
    }

    @Transactional(readOnly = true)
    public PricePreview preview(String clerkUserId, String voucherCode) {
        User customer = customer(clerkUserId);
        List<CheckoutRepository.CartLineRow> lines = checkout.findCartLines(customer.getId());
        if (lines.isEmpty()) {
            throw new BusinessException(ErrorCode.CHECKOUT_CART_EMPTY);
        }
        CheckoutRepository.VoucherRow voucher = findVoucher(voucherCode, false);
        return calculate(lines, voucher, customer.getId());
    }

    @Transactional(readOnly = true)
    public Optional<Long> findExistingOrderId(String clerkUserId, String idempotencyKey, String requestHash) {
        User customer = customer(clerkUserId);
        return checkout.findOrderByIdempotencyKey(customer.getId(), idempotencyKey)
                .map(existing -> existingOrderId(existing, requestHash));
    }

    @Transactional
    public long createOrder(String clerkUserId, CheckoutRequest request,
                            String idempotencyKey, String requestHash) {
        return placeOrder(clerkUserId, request, idempotencyKey, requestHash, "127.0.0.1").orderId();
    }

    @Transactional
    public PlacedOrder placeOrder(String clerkUserId, CheckoutRequest request,
                                  String idempotencyKey, String requestHash, String clientIp) {
        User customer = customer(clerkUserId);
        Optional<CheckoutRepository.IdempotentOrder> existing =
                checkout.findOrderByIdempotencyKey(customer.getId(), idempotencyKey);
        if (existing.isPresent()) {
            return new PlacedOrder(existingOrderId(existing.get(), requestHash), null);
        }
        Shipping shipping = shipping(customer.getId(), request.addressId(), request.newAddress());

        Long cartId = checkout.lockCustomerCart(customer.getId()).orElse(null);
        if (cartId == null) {
            throw new BusinessException(ErrorCode.CHECKOUT_CART_EMPTY);
        }
        List<CheckoutRepository.CartLineRow> lines = checkout.lockCartLines(cartId);
        if (lines.isEmpty()) {
            throw new BusinessException(ErrorCode.CHECKOUT_CART_EMPTY);
        }
        for (CheckoutRepository.CartLineRow line : lines) {
            if (!"ACTIVE".equals(line.productStatus()) || !line.variantActive()
                    || line.stockQuantity() < line.quantity()) {
                throw new BusinessException(ErrorCode.CHECKOUT_OUT_OF_STOCK,
                        "Sản phẩm " + line.productName() + " (" + line.sku() + ") vừa hết hàng hoặc ngừng kinh doanh; "
                                + "chỉ còn " + Math.max(line.stockQuantity(), 0) + " sản phẩm.",
                        Map.of("variantId", line.variantId(), "availableQuantity", Math.max(line.stockQuantity(), 0)));
            }
        }

        CheckoutRepository.VoucherRow voucher = findVoucher(request.voucherCode(), true);
        PricePreview amounts = calculate(lines, voucher, customer.getId());
        String note = clean(request.note());
        String method = request.paymentMethod().name();
        long orderId = checkout.createOrder(customer.getId(), idempotencyKey, requestHash,
                voucher == null ? null : voucher.id(), method,
                shipping.recipientName(), shipping.recipientPhone(), shipping.address(), note,
                amounts.subtotal(), amounts.voucherDiscount(), amounts.shippingFee(), amounts.finalTotal());

        for (CheckoutRepository.CartLineRow line : lines) {
            BigDecimal lineSubtotal = line.salePrice().multiply(BigDecimal.valueOf(line.quantity()))
                    .setScale(2, RoundingMode.HALF_UP);
            checkout.addOrderItem(orderId, line, lineSubtotal);
            if (!checkout.decrementStock(line.variantId(), line.quantity())) {
                throw new BusinessException(ErrorCode.CHECKOUT_OUT_OF_STOCK,
                        "Sản phẩm " + line.productName() + " (" + line.sku() + ") vừa hết hàng; "
                                + "vui lòng cập nhật lại giỏ hàng.",
                        Map.of("variantId", line.variantId(), "availableQuantity", 0));
            }
            checkout.addInventoryDeduction(line.variantId(), orderId, line.stockQuantity(),
                    line.quantity(), customer.getId());
        }

        if (voucher != null && !checkout.incrementVoucherUsage(voucher.id())) {
            throw invalidVoucher("Voucher vừa hết lượt sử dụng, vui lòng chọn mã khác.");
        }
        checkout.addInitialOrderHistory(orderId, customer.getId());
        PaymentAttemptResponse paymentAttempt = null;
        if (request.paymentMethod() == PaymentMethod.COD) {
            checkout.createCodPayment(orderId, amounts.finalTotal());
        } else if (request.paymentMethod() == PaymentMethod.SANDBOX) {
            paymentAttempt = payments.createAttempt(clerkUserId, orderId,
                    new CreatePaymentRequest(Provider.VNPAY_SANDBOX), clientIp);
        }
        checkout.clearCart(cartId);
        return new PlacedOrder(orderId, paymentAttempt);
    }

    private long existingOrderId(CheckoutRepository.IdempotentOrder existing, String requestHash) {
        if (!existing.requestHash().equals(requestHash)) {
            throw new BusinessException(ErrorCode.CHECKOUT_IDEMPOTENCY_KEY_REUSED);
        }
        return existing.orderId();
    }

    private PricePreview calculate(List<CheckoutRepository.CartLineRow> lines,
                                   CheckoutRepository.VoucherRow voucher, long userId) {
        BigDecimal subtotal = subtotal(lines);
        BigDecimal discount = ZERO;
        if (voucher != null) {
            BigDecimal eligibleSubtotal = eligibleSubtotal(voucher, lines);
            validateVoucher(voucher, subtotal, eligibleSubtotal, userId);
            if ("PERCENT".equals(voucher.discountType())) {
                discount = eligibleSubtotal.multiply(voucher.discountValue())
                        .divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
                if (voucher.maxDiscountAmount() != null) {
                    discount = discount.min(voucher.maxDiscountAmount());
                }
            } else {
                discount = voucher.discountValue().min(eligibleSubtotal);
            }
            discount = discount.min(eligibleSubtotal).setScale(2, RoundingMode.HALF_UP);
        }
        BigDecimal shippingFee = ShippingFee.forSubtotal(subtotal);
        BigDecimal finalTotal = subtotal.subtract(discount).max(ZERO).add(shippingFee)
                .setScale(2, RoundingMode.HALF_UP);
        return new PricePreview(subtotal, discount, shippingFee, finalTotal);
    }

    /** Items a voucher may discount: its category and active descendants, as in the cart quote (N1-35). */
    private BigDecimal eligibleSubtotal(CheckoutRepository.VoucherRow voucher,
                                        List<CheckoutRepository.CartLineRow> lines) {
        if (voucher.applicableCategoryId() == null) {
            return subtotal(lines);
        }
        Set<Long> categoryIds = Set.copyOf(checkout.activeCategoryTree(voucher.applicableCategoryId()));
        return subtotal(lines.stream().filter(line -> categoryIds.contains(line.categoryId())).toList());
    }

    private void validateVoucher(CheckoutRepository.VoucherRow voucher, BigDecimal subtotal,
                                 BigDecimal eligibleSubtotal, long userId) {
        OffsetDateTime now = OffsetDateTime.now();
        if (!voucher.active() || now.isBefore(voucher.startAt()) || now.isAfter(voucher.endAt())
                || voucher.usedCount() >= voucher.usageLimit()) {
            throw invalidVoucher("Voucher đã hết hạn, bị tắt hoặc hết lượt sử dụng.");
        }
        long usedByCustomer = checkout.countCustomerVoucherOrders(userId, voucher.id());
        if (usedByCustomer >= voucher.perUserLimit()) {
            throw invalidVoucher("Bạn đã sử dụng hết lượt áp dụng voucher này.");
        }
        if (voucher.applicableCategoryId() != null && eligibleSubtotal.signum() == 0) {
            throw invalidVoucher("Voucher không áp dụng cho danh mục sản phẩm trong giỏ hàng.");
        }
        if (subtotal.compareTo(voucher.minOrderValue()) < 0) {
            throw invalidVoucher("Giỏ hàng chưa đạt giá trị tối thiểu để áp dụng voucher.");
        }
    }

    private CheckoutRepository.VoucherRow findVoucher(String code, boolean lock) {
        if (code == null || code.isBlank()) {
            return null;
        }
        return (lock ? checkout.lockVoucher(code) : checkout.findVoucher(code))
                .orElseThrow(() -> invalidVoucher("Không tìm thấy mã voucher."));
    }

    private Shipping shipping(long userId, Long addressId, NewAddress newAddress) {
        if ((addressId == null) == (newAddress == null)) {
            throw new BusinessException(ErrorCode.CHECKOUT_ADDRESS_INVALID,
                    "Hãy chọn một địa chỉ đã lưu hoặc nhập địa chỉ giao hàng mới.", null);
        }
        if (addressId != null) {
            CheckoutRepository.AddressRow address = checkout.findAddress(userId, addressId)
                    .orElseThrow(() -> new BusinessException(ErrorCode.CHECKOUT_ADDRESS_INVALID));
            return new Shipping(address.recipientName(), address.recipientPhone(),
                    String.join(", ", address.streetAddress(), address.ward(), address.district(), address.province()));
        }
        return new Shipping(newAddress.recipientName().trim(), newAddress.recipientPhone().trim(),
                String.join(", ", newAddress.streetAddress().trim(), newAddress.ward().trim(),
                        newAddress.district().trim(), newAddress.province().trim()));
    }

    private User customer(String clerkUserId) {
        User user = accounts.loadOrProvision(clerkUserId);
        if (user.getRole() != User.Role.CUSTOMER) {
            throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        }
        return user;
    }

    private static BigDecimal subtotal(List<CheckoutRepository.CartLineRow> lines) {
        return lines.stream()
                .map(line -> line.salePrice().multiply(BigDecimal.valueOf(line.quantity())))
                .reduce(ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);
    }

    private static CartLine cartLine(CheckoutRepository.CartLineRow line) {
        return new CartLine(line.productId(), line.variantId(), line.productName(), line.variantName(),
                line.sku(), line.listPrice(), line.salePrice(), line.quantity(),
                line.salePrice().multiply(BigDecimal.valueOf(line.quantity())).setScale(2, RoundingMode.HALF_UP));
    }

    private static AddressOption addressOption(CheckoutRepository.AddressRow address) {
        return new AddressOption(address.id(), address.recipientName(), address.recipientPhone(),
                address.province(), address.district(), address.ward(), address.streetAddress(),
                address.isDefault());
    }

    private static String clean(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static BusinessException invalidVoucher(String message) {
        return new BusinessException(ErrorCode.CHECKOUT_VOUCHER_INVALID, message, null);
    }

    private record Shipping(String recipientName, String recipientPhone, String address) {}
}
