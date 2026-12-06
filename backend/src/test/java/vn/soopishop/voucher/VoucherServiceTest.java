package vn.soopishop.voucher;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static vn.soopishop.voucher.VoucherDtos.*;

class VoucherServiceTest {
    private static final Instant NOW_INSTANT = Instant.parse("2026-12-06T12:00:00Z");
    private static final OffsetDateTime NOW = OffsetDateTime.ofInstant(NOW_INSTANT, ZoneOffset.UTC);

    private VoucherRepository repository;
    private VoucherService service;

    @BeforeEach
    void setup() {
        repository = mock(VoucherRepository.class);
        service = new VoucherService(repository, Clock.fixed(NOW_INSTANT, ZoneOffset.UTC));
        when(repository.findUserIdByClerkId("user_customer")).thenReturn(Optional.of(10L));
    }

    private VoucherAdminView voucher(
            DiscountType type,
            String value,
            String maxDiscount,
            String minOrder,
            int usageLimit,
            int usedCount,
            int perUserLimit,
            Long categoryId,
            OffsetDateTime startAt,
            OffsetDateTime endAt,
            boolean active
    ) {
        return new VoucherAdminView(
                1L, "SOOPI10", "Giảm 10%", type,
                new BigDecimal(value),
                maxDiscount == null ? null : new BigDecimal(maxDiscount),
                new BigDecimal(minOrder),
                usageLimit, usedCount, perUserLimit,
                categoryId, categoryId == null ? null : "RAM",
                startAt, endAt, active, NOW.minusDays(10)
        );
    }

    private void expect(ErrorCode expected, Runnable action) {
        BusinessException ex = assertThrows(BusinessException.class, action::run);
        assertEquals(expected, ex.code());
    }

    @Test
    void applyPercentVoucherRespectsMaxDiscountCap() {
        when(repository.findByCodeIgnoreCase("SOOPI10")).thenReturn(Optional.of(
                voucher(DiscountType.PERCENT, "10", "500000", "2000000", 100, 10, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        when(repository.countActiveUserOrdersWithVoucher(10L, 1L)).thenReturn(0);

        ApplyVoucherResponse res = service.apply("user_customer",
                new ApplyVoucherRequest(" soopi10 ", new BigDecimal("8000000"), List.of(2L)));

        assertEquals("SOOPI10", res.code());
        assertEquals(0, new BigDecimal("500000").compareTo(res.discountAmount()));
        assertEquals(0, new BigDecimal("7500000").compareTo(res.finalTotal()));
    }

    @Test
    void applyFixedVoucherClampsDiscountAndFinalTotalAtZero() {
        when(repository.findByCodeIgnoreCase("GIAM500K")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "500000", null, "0", 10, 1, 1, 3L,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        when(repository.countActiveUserOrdersWithVoucher(10L, 1L)).thenReturn(0);

        ApplyVoucherResponse res = service.apply("user_customer",
                new ApplyVoucherRequest("GIAM500K", new BigDecimal("400000"), List.of(3L)));

        assertEquals(0, new BigDecimal("400000").compareTo(res.discountAmount()));
        assertEquals(0, BigDecimal.ZERO.compareTo(res.finalTotal()));
    }

    @Test
    void applyRejectsAllFiveInvalidConditionsWithSpecificErrorCodes() {
        // 1. Not found & inactive
        when(repository.findByCodeIgnoreCase("MISSING")).thenReturn(Optional.empty());
        expect(ErrorCode.VOUCHER_NOT_FOUND, () ->
                service.apply("user_customer", new ApplyVoucherRequest("MISSING", new BigDecimal("1000000"), List.of())));

        when(repository.findByCodeIgnoreCase("OFF")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "0", 10, 0, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), false)
        ));
        expect(ErrorCode.VOUCHER_INACTIVE, () ->
                service.apply("user_customer", new ApplyVoucherRequest("OFF", new BigDecimal("1000000"), List.of())));

        // 2. Not started & expired
        when(repository.findByCodeIgnoreCase("FUTURE")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "0", 10, 0, 1, null,
                        NOW.plusHours(1), NOW.plusDays(2), true)
        ));
        expect(ErrorCode.VOUCHER_NOT_STARTED, () ->
                service.apply("user_customer", new ApplyVoucherRequest("FUTURE", new BigDecimal("1000000"), List.of())));

        when(repository.findByCodeIgnoreCase("EXPIRED")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "0", 10, 0, 1, null,
                        NOW.minusDays(2), NOW.minusMinutes(1), true)
        ));
        expect(ErrorCode.VOUCHER_EXPIRED, () ->
                service.apply("user_customer", new ApplyVoucherRequest("EXPIRED", new BigDecimal("1000000"), List.of())));

        // 3. Global usage limit & per-user limit
        when(repository.findByCodeIgnoreCase("SOLDOUT")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "0", 10, 10, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        expect(ErrorCode.VOUCHER_USAGE_LIMIT_REACHED, () ->
                service.apply("user_customer", new ApplyVoucherRequest("SOLDOUT", new BigDecimal("1000000"), List.of())));

        when(repository.findByCodeIgnoreCase("ONCE")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "0", 10, 2, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        when(repository.countActiveUserOrdersWithVoucher(10L, 1L)).thenReturn(1);
        expect(ErrorCode.VOUCHER_USER_LIMIT_REACHED, () ->
                service.apply("user_customer", new ApplyVoucherRequest("ONCE", new BigDecimal("1000000"), List.of())));

        // 4. Min order value
        when(repository.countActiveUserOrdersWithVoucher(10L, 1L)).thenReturn(0);
        when(repository.findByCodeIgnoreCase("MIN8M")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "500000", null, "8000000", 10, 2, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        expect(ErrorCode.VOUCHER_MIN_ORDER_NOT_MET, () ->
                service.apply("user_customer", new ApplyVoucherRequest("MIN8M", new BigDecimal("7999999"), List.of())));

        // 5. Category mismatch
        when(repository.findByCodeIgnoreCase("GPU")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "500000", null, "0", 10, 2, 1, 5L,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        expect(ErrorCode.VOUCHER_CATEGORY_NOT_APPLICABLE, () ->
                service.apply("user_customer", new ApplyVoucherRequest("GPU", new BigDecimal("10000000"), List.of(1L, 2L))));
    }

    @Test
    void createAndUpdateValidateBusinessRules() {
        VoucherInput invalidDates = new VoucherInput(
                "TEST10", "Test", DiscountType.PERCENT, new BigDecimal("10"), null,
                BigDecimal.ZERO, 10, 1, null, NOW.plusDays(1), NOW, true
        );
        expect(ErrorCode.VALIDATION_ERROR, () -> service.create(invalidDates));

        VoucherInput over100Percent = new VoucherInput(
                "TEST10", "Test", DiscountType.PERCENT, new BigDecimal("101"), null,
                BigDecimal.ZERO, 10, 1, null, NOW, NOW.plusDays(1), true
        );
        expect(ErrorCode.VALIDATION_ERROR, () -> service.create(over100Percent));

        when(repository.existsByCodeIgnoreCase("TEST10", null)).thenReturn(true);
        VoucherInput duplicate = new VoucherInput(
                "test10", "Test", DiscountType.PERCENT, new BigDecimal("10"), null,
                BigDecimal.ZERO, 10, 1, null, NOW, NOW.plusDays(1), true
        );
        expect(ErrorCode.VOUCHER_DUPLICATE_CODE, () -> service.create(duplicate));

        when(repository.findById(1L)).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "0", 10, 5, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        when(repository.existsByCodeIgnoreCase("SOOPI10", 1L)).thenReturn(false);
        VoucherInput lowerUsageLimit = new VoucherInput(
                "SOOPI10", "Test", DiscountType.FIXED, new BigDecimal("100000"), null,
                BigDecimal.ZERO, 4, 1, null, NOW.minusDays(1), NOW.plusDays(1), true
        );
        expect(ErrorCode.VALIDATION_ERROR, () -> service.update(1L, lowerUsageLimit));
    }
}
