package vn.soopishop.voucher;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import static vn.soopishop.voucher.VoucherDtos.*;

@Service
public class VoucherService {
    private static final BigDecimal ONE_HUNDRED = BigDecimal.valueOf(100);

    private final VoucherRepository vouchers;
    private final Clock clock;

    @Autowired
    public VoucherService(VoucherRepository vouchers) {
        this(vouchers, Clock.systemUTC());
    }

    VoucherService(VoucherRepository vouchers, Clock clock) {
        this.vouchers = vouchers;
        this.clock = clock;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public VoucherPage list(String query, Boolean active, int page, int size) {
        String normalizedQuery = query == null ? "" : query.strip();
        if (page < 0 || size < 1 || size > 100 || normalizedQuery.length() > 150) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR);
        }
        return vouchers.search(normalizedQuery, active, page, size);
    }

    @Transactional(readOnly = true)
    public List<PublicVoucherView> listPublicActive() {
        return vouchers.findPublicActive(OffsetDateTime.now(clock));
    }

    @Transactional(readOnly = true)
    public VoucherAdminView get(long id) {
        return vouchers.findById(id)
                .orElseThrow(() -> new BusinessException(ErrorCode.VOUCHER_NOT_FOUND));
    }

    @Transactional
    public VoucherAdminView create(VoucherInput input) {
        VoucherInput normalized = validateAndNormalize(input, null);
        return vouchers.insert(normalized);
    }

    @Transactional
    public VoucherAdminView update(long id, VoucherInput input) {
        VoucherAdminView existing = vouchers.findByIdForUpdate(id)
                .orElseThrow(() -> new BusinessException(ErrorCode.VOUCHER_NOT_FOUND));
        VoucherInput normalized = validateAndNormalize(input, id);
        if (normalized.usageLimit() < existing.usedCount()) {
            throw new BusinessException(
                    ErrorCode.VALIDATION_ERROR,
                    "Giới hạn lượt dùng không thể nhỏ hơn số lượt đã sử dụng (" + existing.usedCount() + ")",
                    null
            );
        }
        return vouchers.update(id, normalized)
                .orElseThrow(() -> new BusinessException(ErrorCode.VOUCHER_NOT_FOUND));
    }

    @Transactional
    public VoucherAdminView updateStatus(long id, boolean active) {
        return vouchers.updateStatus(id, active)
                .orElseThrow(() -> new BusinessException(ErrorCode.VOUCHER_NOT_FOUND));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public ApplyVoucherResponse apply(String clerkUserId, ApplyVoucherRequest request) {
        String normalizedCode = request.voucherCode().strip().toUpperCase(Locale.ROOT);
        if (normalizedCode.isEmpty()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR);
        }
        VoucherRepository.UserAccess user = vouchers.findUserAccessByClerkId(clerkUserId)
                .orElseThrow(() -> new BusinessException(ErrorCode.AUTH_USER_NOT_SYNCED));
        if ("LOCKED".equalsIgnoreCase(user.status())) {
            throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        }
        if (!"CUSTOMER".equalsIgnoreCase(user.role())) {
            throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        }
        long userId = user.id();
        if (vouchers.hasInactiveCartItems(userId)) {
            throw new BusinessException(ErrorCode.CART_ITEM_INACTIVE);
        }
        var cartSubtotals = vouchers.findCartSubtotals(userId);
        if (cartSubtotals.isEmpty()) {
            throw new BusinessException(ErrorCode.CART_EMPTY);
        }
        BigDecimal subtotal = cartSubtotals.stream()
                .map(VoucherRepository.CartCategorySubtotal::subtotal)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        // 1. Ton tai & dang hoat dong
        VoucherAdminView voucher = vouchers.findByCodeIgnoreCase(normalizedCode)
                .orElseThrow(() -> new BusinessException(ErrorCode.VOUCHER_NOT_FOUND));
        if (!voucher.active()) {
            throw new BusinessException(ErrorCode.VOUCHER_NOT_FOUND);
        }

        // 2. Trong khoang thoi gian hieu luc
        OffsetDateTime now = OffsetDateTime.now(clock);
        if (now.isBefore(voucher.startAt())) {
            throw new BusinessException(ErrorCode.VOUCHER_EXPIRED, "Mã giảm giá chưa đến thời gian áp dụng", null);
        }
        if (now.isAfter(voucher.endAt())) {
            throw new BusinessException(ErrorCode.VOUCHER_EXPIRED);
        }

        // 3. Con luot su dung toan he thong & theo tung khach hang
        if (voucher.usedCount() >= voucher.usageLimit()) {
            throw new BusinessException(ErrorCode.VOUCHER_USAGE_LIMIT_EXCEEDED);
        }
        int userUsedCount = vouchers.countActiveUserOrdersWithVoucher(userId, voucher.id());
        if (userUsedCount >= voucher.perUserLimit()) {
            throw new BusinessException(ErrorCode.VOUCHER_USAGE_LIMIT_EXCEEDED,
                    "Bạn đã sử dụng hết lượt cho phép của mã giảm giá này", null);
        }

        // 4. Dat gia tri don toi thieu
        if (subtotal.compareTo(voucher.minOrderValue()) < 0) {
            throw new BusinessException(ErrorCode.VOUCHER_MIN_ORDER_NOT_MET, null,
                    Map.of("minOrderValue", voucher.minOrderValue()));
        }

        // 5. Dung pham vi danh muc san pham (neu voucher gioi han danh muc)
        BigDecimal eligibleSubtotal = subtotal;
        if (voucher.applicableCategoryId() != null) {
            var eligibleIds = new java.util.HashSet<>(vouchers.activeCategoryTree(voucher.applicableCategoryId()));
            var eligibleItems = cartSubtotals.stream()
                    .filter(category -> eligibleIds.contains(category.categoryId())).toList();
            if (eligibleItems.isEmpty()) {
                throw new BusinessException(ErrorCode.VOUCHER_CATEGORY_MISMATCH);
            }
            eligibleSubtotal = eligibleItems.stream().map(VoucherRepository.CartCategorySubtotal::subtotal)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
        }

        // Minimum order and shipping use the whole cart. Both discount types are
        // limited to eligible categories (including active descendants).
        // Tinh so tien giam & dam bao Final Total >= 0 (BR-CART-02)
        BigDecimal discount;
        if (voucher.discountType() == DiscountType.FIXED) {
            discount = voucher.discountValue();
        } else {
            discount = eligibleSubtotal.multiply(voucher.discountValue())
                    .divide(ONE_HUNDRED, 2, RoundingMode.HALF_UP);
            if (voucher.maxDiscountAmount() != null && discount.compareTo(voucher.maxDiscountAmount()) > 0) {
                discount = voucher.maxDiscountAmount();
            }
        }

        if (discount.compareTo(eligibleSubtotal) > 0) {
            discount = eligibleSubtotal;
        }
        // This is the provisional G-01 estimate. Checkout must recalculate the quote.
        BigDecimal shippingFee = subtotal.compareTo(BigDecimal.valueOf(2_000_000)) >= 0
                ? BigDecimal.ZERO : BigDecimal.valueOf(30_000);
        BigDecimal finalTotal = subtotal.subtract(discount).max(BigDecimal.ZERO).add(shippingFee);

        return new ApplyVoucherResponse(
                new AppliedVoucher(voucher.id(), voucher.code(), voucher.name(), voucher.discountType(),
                        voucher.discountValue(), voucher.maxDiscountAmount()),
                subtotal,
                discount,
                shippingFee,
                finalTotal
        );
    }

    private VoucherInput validateAndNormalize(VoucherInput input, Long excludeId) {
        String code = input.code().strip().toUpperCase(Locale.ROOT);
        String name = input.name().strip();
        if (code.length() < 3 || name.isEmpty()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR);
        }
        if (input.perUserLimit() > input.usageLimit()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "Lượt dùng mỗi khách không thể lớn hơn tổng lượt dùng", null);
        }
        if (!input.endAt().isAfter(input.startAt())) {
            throw new BusinessException(
                    ErrorCode.VALIDATION_ERROR,
                    "Thời gian kết thúc phải sau thời gian bắt đầu",
                    null
            );
        }
        if (input.discountType() == DiscountType.PERCENT && input.discountValue().compareTo(ONE_HUNDRED) > 0) {
            throw new BusinessException(
                    ErrorCode.VALIDATION_ERROR,
                    "Giá trị giảm theo phần trăm không được vượt quá 100%",
                    null
            );
        }
        if (input.applicableCategoryId() != null && !vouchers.categoryExists(input.applicableCategoryId())) {
            throw new BusinessException(ErrorCode.CATALOG_NOT_FOUND);
        }
        if (vouchers.existsByCodeIgnoreCase(code, excludeId)) {
            throw new BusinessException(ErrorCode.VOUCHER_CODE_ALREADY_EXISTS);
        }
        return new VoucherInput(
                code,
                name,
                input.discountType(),
                input.discountValue(),
                input.discountType() == DiscountType.PERCENT ? input.maxDiscountAmount() : null,
                input.minOrderValue(),
                input.usageLimit(),
                input.perUserLimit(),
                input.applicableCategoryId(),
                input.startAt(),
                input.endAt(),
                input.active()
        );
    }
}
