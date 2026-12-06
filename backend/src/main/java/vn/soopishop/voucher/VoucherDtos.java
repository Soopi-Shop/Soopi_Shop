package vn.soopishop.voucher;

import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

public final class VoucherDtos {
    private VoucherDtos() {}

    public enum DiscountType {
        PERCENT, FIXED
    }

    public record VoucherAdminView(
            long id,
            String code,
            String name,
            DiscountType discountType,
            BigDecimal discountValue,
            BigDecimal maxDiscountAmount,
            BigDecimal minOrderValue,
            int usageLimit,
            int usedCount,
            int perUserLimit,
            Long applicableCategoryId,
            String applicableCategoryName,
            OffsetDateTime startAt,
            OffsetDateTime endAt,
            boolean active,
            OffsetDateTime createdAt
    ) {}

    public record VoucherPage(
            List<VoucherAdminView> items,
            int page,
            int size,
            long totalElements,
            long totalPages
    ) {}

    public record VoucherInput(
            @NotBlank @Size(min = 3, max = 50) @Pattern(regexp = "[A-Za-z0-9_-]+") String code,
            @NotBlank @Size(max = 255) String name,
            @NotNull DiscountType discountType,
            @NotNull @DecimalMin(value = "0.01") @Digits(integer = 12, fraction = 2) BigDecimal discountValue,
            @DecimalMin(value = "0") @Digits(integer = 12, fraction = 2) BigDecimal maxDiscountAmount,
            @NotNull @DecimalMin(value = "0") @Digits(integer = 12, fraction = 2) BigDecimal minOrderValue,
            @NotNull @Min(1) Integer usageLimit,
            @NotNull @Min(1) Integer perUserLimit,
            @Positive Long applicableCategoryId,
            @NotNull OffsetDateTime startAt,
            @NotNull OffsetDateTime endAt,
            @NotNull Boolean active
    ) {}

    public record VoucherStatusRequest(@NotNull Boolean active) {}

    public record ApplyVoucherRequest(
            @NotBlank @Size(max = 50) String code,
            @NotNull @DecimalMin("0") @Digits(integer = 12, fraction = 2) BigDecimal subtotal,
            List<@NotNull @Positive Long> categoryIds
    ) {}

    public record ApplyVoucherResponse(
            long voucherId,
            String code,
            String name,
            DiscountType discountType,
            BigDecimal discountAmount,
            BigDecimal finalTotal
    ) {}
}
