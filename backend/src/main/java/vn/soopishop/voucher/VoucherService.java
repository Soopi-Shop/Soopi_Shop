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
        if (page < 0 || size < 1 || size > 100 || query.length() > 150) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR);
        }
        return vouchers.search(query.strip(), active, page, size);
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
        VoucherAdminView existing = vouchers.findById(id)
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

    @Transactional(readOnly = true)
    public ApplyVoucherResponse apply(String clerkUserId, ApplyVoucherRequest request) {
        String normalizedCode = request.code().strip().toUpperCase(Locale.ROOT);
        if (normalizedCode.isEmpty()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR);
        }
        long userId = vouchers.findUserIdByClerkId(clerkUserId)
                .orElseThrow(() -> new BusinessException(ErrorCode.AUTH_USER_NOT_SYNCED));

        // 1. Ton tai & dang hoat dong
        VoucherAdminView voucher = vouchers.findByCodeIgnoreCase(normalizedCode)
                .orElseThrow(() -> new BusinessException(ErrorCode.VOUCHER_NOT_FOUND));
        if (!voucher.active()) {
            throw new BusinessException(ErrorCode.VOUCHER_INACTIVE);
        }

        // 2. Trong khoang thoi gian hieu luc
        OffsetDateTime now = OffsetDateTime.now(clock);
        if (now.isBefore(voucher.startAt())) {
            throw new BusinessException(ErrorCode.VOUCHER_NOT_STARTED);
        }
        if (now.isAfter(voucher.endAt())) {
            throw new BusinessException(ErrorCode.VOUCHER_EXPIRED);
        }

        // 3. Con luot su dung toan he thong & theo tung khach hang
        if (voucher.usedCount() >= voucher.usageLimit()) {
            throw new BusinessException(ErrorCode.VOUCHER_USAGE_LIMIT_REACHED);
        }
        int userUsedCount = vouchers.countActiveUserOrdersWithVoucher(userId, voucher.id());
        if (userUsedCount >= voucher.perUserLimit()) {
            throw new BusinessException(ErrorCode.VOUCHER_USER_LIMIT_REACHED);
        }

        // 4. Dat gia tri don toi thieu
        BigDecimal subtotal = request.subtotal();
        if (subtotal.compareTo(voucher.minOrderValue()) < 0) {
            throw new BusinessException(ErrorCode.VOUCHER_MIN_ORDER_NOT_MET);
        }

        // 5. Dung pham vi danh muc san pham (neu voucher gioi han danh muc)
        if (voucher.applicableCategoryId() != null) {
            List<Long> categoryIds = request.categoryIds();
            if (categoryIds == null || !categoryIds.contains(voucher.applicableCategoryId())) {
                throw new BusinessException(ErrorCode.VOUCHER_CATEGORY_NOT_APPLICABLE);
            }
        }

        // Tinh so tien giam & dam bao Final Total >= 0 (BR-CART-02)
        BigDecimal discount;
        if (voucher.discountType() == DiscountType.FIXED) {
            discount = voucher.discountValue();
        } else {
            discount = subtotal.multiply(voucher.discountValue())
                    .divide(ONE_HUNDRED, 2, RoundingMode.HALF_UP);
            if (voucher.maxDiscountAmount() != null && discount.compareTo(voucher.maxDiscountAmount()) > 0) {
                discount = voucher.maxDiscountAmount();
            }
        }

        if (discount.compareTo(subtotal) > 0) {
            discount = subtotal;
        }
        BigDecimal finalTotal = subtotal.subtract(discount).max(BigDecimal.ZERO);

        return new ApplyVoucherResponse(
                voucher.id(),
                voucher.code(),
                voucher.name(),
                voucher.discountType(),
                discount,
                finalTotal
        );
    }

    private VoucherInput validateAndNormalize(VoucherInput input, Long excludeId) {
        String code = input.code().strip().toUpperCase(Locale.ROOT);
        String name = input.name().strip();
        if (code.length() < 3 || name.isEmpty()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR);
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
            throw new BusinessException(ErrorCode.VOUCHER_DUPLICATE_CODE);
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
