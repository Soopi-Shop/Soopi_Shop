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
import vn.soopishop.voucher.VoucherRepository.CartCategorySubtotal;
import vn.soopishop.voucher.VoucherRepository.UserAccess;

class VoucherServiceTest {
    private static final Instant NOW_INSTANT = Instant.parse("2026-12-06T12:00:00Z");
    private static final OffsetDateTime NOW = OffsetDateTime.ofInstant(NOW_INSTANT, ZoneOffset.UTC);

    private VoucherRepository repository;
    private VoucherService service;

    @BeforeEach
    void setup() {
        repository = mock(VoucherRepository.class);
        service = new VoucherService(repository, Clock.fixed(NOW_INSTANT, ZoneOffset.UTC));
        when(repository.findUserAccessByClerkId("user_customer"))
                .thenReturn(Optional.of(new UserAccess(10L, "CUSTOMER", "ACTIVE")));
        when(repository.activeCategoryTree(anyLong())).thenAnswer(call -> List.of(call.<Long>getArgument(0)));
        cart("1000000", 2L);
    }

    private void cart(String subtotal, long categoryId) {
        when(repository.findCartSubtotals(10L))
                .thenReturn(List.of(new CartCategorySubtotal(categoryId, new BigDecimal(subtotal))));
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
        cart("8000000", 2L);
        when(repository.findByCodeIgnoreCase("SOOPI10")).thenReturn(Optional.of(
                voucher(DiscountType.PERCENT, "10", "500000", "2000000", 100, 10, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        when(repository.countActiveUserOrdersWithVoucher(10L, 1L)).thenReturn(0);

        ApplyVoucherResponse res = service.apply("user_customer",
                new ApplyVoucherRequest(" soopi10 "));

        assertEquals("SOOPI10", res.voucher().code());
        assertEquals(0, new BigDecimal("500000").compareTo(res.voucherDiscount()));
        assertEquals(0, BigDecimal.ZERO.compareTo(res.shippingFee()));
        assertEquals(0, new BigDecimal("7500000").compareTo(res.finalTotal()));
    }

    @Test
    void applyFixedVoucherClampsDiscountAndAddsEstimatedShipping() {
        cart("400000", 3L);
        when(repository.findByCodeIgnoreCase("GIAM500K")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "500000", null, "0", 10, 1, 1, 3L,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        when(repository.countActiveUserOrdersWithVoucher(10L, 1L)).thenReturn(0);

        ApplyVoucherResponse res = service.apply("user_customer",
                new ApplyVoucherRequest("GIAM500K"));

        assertEquals(0, new BigDecimal("400000").compareTo(res.voucherDiscount()));
        assertEquals(0, new BigDecimal("30000").compareTo(res.shippingFee()));
        assertEquals(0, new BigDecimal("30000").compareTo(res.finalTotal()));
    }

    @Test
    void applyRejectsEmptyCart() {
        when(repository.findCartSubtotals(10L)).thenReturn(List.of());
        expect(ErrorCode.CART_EMPTY, () -> service.apply("user_customer", new ApplyVoucherRequest("SOOPI10")));
        verify(repository, never()).findByCodeIgnoreCase(anyString());
    }

    @Test
    void applyBlocksLockedAccountAndNonCustomerRolesAtServiceLayer() {
        when(repository.findUserAccessByClerkId("user_locked"))
                .thenReturn(Optional.of(new UserAccess(11L, "CUSTOMER", "LOCKED")));
        when(repository.findUserAccessByClerkId("user_admin"))
                .thenReturn(Optional.of(new UserAccess(12L, "ADMIN", "ACTIVE")));
        when(repository.findUserAccessByClerkId("user_staff"))
                .thenReturn(Optional.of(new UserAccess(13L, "STAFF", "ACTIVE")));

        expect(ErrorCode.AUTH_ACCOUNT_LOCKED, () -> service.apply("user_locked", new ApplyVoucherRequest("SOOPI10")));
        expect(ErrorCode.AUTH_FORBIDDEN, () -> service.apply("user_admin", new ApplyVoucherRequest("SOOPI10")));
        expect(ErrorCode.AUTH_FORBIDDEN, () -> service.apply("user_staff", new ApplyVoucherRequest("SOOPI10")));
        verify(repository, never()).findCartSubtotals(11L);
        verify(repository, never()).findCartSubtotals(12L);
        verify(repository, never()).findCartSubtotals(13L);
    }

    @Test
    void applyRejectsAllFiveInvalidConditionsWithSpecificErrorCodes() {
        // 1. Not found & inactive
        when(repository.findByCodeIgnoreCase("MISSING")).thenReturn(Optional.empty());
        expect(ErrorCode.VOUCHER_NOT_FOUND, () ->
                service.apply("user_customer", new ApplyVoucherRequest("MISSING")));

        when(repository.findByCodeIgnoreCase("OFF")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "0", 10, 0, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), false)
        ));
        expect(ErrorCode.VOUCHER_NOT_FOUND, () ->
                service.apply("user_customer", new ApplyVoucherRequest("OFF")));

        // 2. Not started & expired
        when(repository.findByCodeIgnoreCase("FUTURE")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "0", 10, 0, 1, null,
                        NOW.plusHours(1), NOW.plusDays(2), true)
        ));
        expect(ErrorCode.VOUCHER_EXPIRED, () ->
                service.apply("user_customer", new ApplyVoucherRequest("FUTURE")));

        when(repository.findByCodeIgnoreCase("EXPIRED")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "0", 10, 0, 1, null,
                        NOW.minusDays(2), NOW.minusMinutes(1), true)
        ));
        expect(ErrorCode.VOUCHER_EXPIRED, () ->
                service.apply("user_customer", new ApplyVoucherRequest("EXPIRED")));

        // 3. Global usage limit & per-user limit
        when(repository.findByCodeIgnoreCase("SOLDOUT")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "0", 10, 10, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        expect(ErrorCode.VOUCHER_USAGE_LIMIT_EXCEEDED, () ->
                service.apply("user_customer", new ApplyVoucherRequest("SOLDOUT")));

        when(repository.findByCodeIgnoreCase("ONCE")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "0", 10, 2, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        when(repository.countActiveUserOrdersWithVoucher(10L, 1L)).thenReturn(1);
        expect(ErrorCode.VOUCHER_USAGE_LIMIT_EXCEEDED, () ->
                service.apply("user_customer", new ApplyVoucherRequest("ONCE")));

        // 4. Min order value
        when(repository.countActiveUserOrdersWithVoucher(10L, 1L)).thenReturn(0);
        when(repository.findByCodeIgnoreCase("MIN8M")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "500000", null, "8000000", 10, 2, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        expect(ErrorCode.VOUCHER_MIN_ORDER_NOT_MET, () ->
                service.apply("user_customer", new ApplyVoucherRequest("MIN8M")));

        // 5. Category mismatch
        when(repository.findByCodeIgnoreCase("GPU")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "500000", null, "0", 10, 2, 1, 5L,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));
        expect(ErrorCode.VOUCHER_CATEGORY_MISMATCH, () ->
                service.apply("user_customer", new ApplyVoucherRequest("GPU")));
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
        expect(ErrorCode.VOUCHER_CODE_ALREADY_EXISTS, () -> service.create(duplicate));

        when(repository.findByIdForUpdate(1L)).thenReturn(Optional.of(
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

    @Test
    void rejectsPerUserLimitAboveTotal() {
        expect(ErrorCode.VALIDATION_ERROR, () -> service.create(new VoucherInput(
                "LIMIT", "Test", DiscountType.FIXED, BigDecimal.TEN, null,
                BigDecimal.ZERO, 1, 2, null, NOW, NOW.plusDays(1), true)));
        verify(repository, never()).insert(any());
    }

    @Test
    void discountsOnlyEligibleDescendantsAndCapsFixedDiscountAtEligibleSubtotal() {
        when(repository.findCartSubtotals(10L)).thenReturn(List.of(
                new CartCategorySubtotal(3L, new BigDecimal("100000")),
                new CartCategorySubtotal(9L, new BigDecimal("20000000"))));
        when(repository.activeCategoryTree(2L)).thenReturn(List.of(2L, 3L));
        for (DiscountType type : DiscountType.values()) {
            when(repository.findByCodeIgnoreCase("SCOPED")).thenReturn(Optional.of(
                    voucher(type, type == DiscountType.PERCENT ? "10" : "500000", null,
                            "1000000", 10, 0, 1, 2L, NOW.minusDays(1), NOW.plusDays(1), true)));
            var result = service.apply("user_customer", new ApplyVoucherRequest("SCOPED"));
            assertEquals(0, new BigDecimal(type == DiscountType.PERCENT ? "10000" : "100000")
                    .compareTo(result.voucherDiscount()));
            assertEquals(0, new BigDecimal("20100000").compareTo(result.subtotalAmount()));
        }
    }

    @Test
    void applyBoundaryTimeWindowUsageAndMinOrderThresholds() {
        // Exact startAt, exact endAt, usedCount = usageLimit - 1, userUsedCount = perUserLimit - 1, subtotal == minOrderValue
        cart("1000000.00", 2L);
        when(repository.countActiveUserOrdersWithVoucher(10L, 1L)).thenReturn(1);
        when(repository.findByCodeIgnoreCase("BOUNDARY")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "1000000.00", 5, 4, 2, null,
                        NOW, NOW, true)
        ));
        ApplyVoucherResponse exactMatch = service.apply("user_customer", new ApplyVoucherRequest("BOUNDARY"));
        assertEquals(0, new BigDecimal("100000").compareTo(exactMatch.voucherDiscount()));

        // 1 second after endAt -> VOUCHER_EXPIRED
        when(repository.findByCodeIgnoreCase("JUST_EXPIRED")).thenReturn(Optional.of(
                voucher(DiscountType.FIXED, "100000", null, "1000000.00", 5, 4, 2, null,
                        NOW.minusDays(1), NOW.minusSeconds(1), true)
        ));
        expect(ErrorCode.VOUCHER_EXPIRED, () ->
                service.apply("user_customer", new ApplyVoucherRequest("JUST_EXPIRED")));

        // 0.01 below minOrderValue -> VOUCHER_MIN_ORDER_NOT_MET
        cart("999999.99", 2L);
        expect(ErrorCode.VOUCHER_MIN_ORDER_NOT_MET, () ->
                service.apply("user_customer", new ApplyVoucherRequest("BOUNDARY")));
    }

    @Test
    void applyBoundaryShippingThresholdAndNonNegativeTotal() {
        when(repository.countActiveUserOrdersWithVoucher(10L, 1L)).thenReturn(0);
        when(repository.findByCodeIgnoreCase("FULL100")).thenReturn(Optional.of(
                voucher(DiscountType.PERCENT, "100", null, "0", 10, 0, 1, null,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));

        // Subtotal = 2,000,000 -> free shipping (0) and 100% discount -> finalTotal = 0 (>= 0)
        cart("2000000", 2L);
        ApplyVoucherResponse freeShip = service.apply("user_customer", new ApplyVoucherRequest("FULL100"));
        assertEquals(0, BigDecimal.ZERO.compareTo(freeShip.shippingFee()));
        assertEquals(0, BigDecimal.ZERO.compareTo(freeShip.finalTotal()));

        // Subtotal = 1,999,999 -> shippingFee = 30,000 and 100% discount -> finalTotal = 30,000 (>= 0)
        cart("1999999", 2L);
        ApplyVoucherResponse paidShip = service.apply("user_customer", new ApplyVoucherRequest("FULL100"));
        assertEquals(0, new BigDecimal("30000").compareTo(paidShip.shippingFee()));
        assertEquals(0, new BigDecimal("30000").compareTo(paidShip.finalTotal()));
    }

    @Test
    void listHandlesNullQuerySafelyAndForwardsDiscountType() {
        when(repository.search("", null, null, 0, 20)).thenReturn(new VoucherPage(List.of(), 0, 20, 0, 0));
        VoucherPage page = service.list(null, null, null, 0, 20);
        assertEquals(0, page.totalElements());
        verify(repository).search("", null, null, 0, 20);

        when(repository.search("SOOPI", true, DiscountType.FIXED, 0, 20)).thenReturn(new VoucherPage(List.of(), 0, 20, 0, 0));
        service.list(" SOOPI ", true, DiscountType.FIXED, 0, 20);
        verify(repository).search("SOOPI", true, DiscountType.FIXED, 0, 20);
    }

    @Test
    void applyUsesHalfUpRoundingAndValidatesMinOrderOnWholeCartSubtotal() {
        when(repository.countActiveUserOrdersWithVoucher(10L, 1L)).thenReturn(0);
        when(repository.findCartSubtotals(10L)).thenReturn(List.of(
                new CartCategorySubtotal(2L, new BigDecimal("100.05")),
                new CartCategorySubtotal(9L, new BigDecimal("999899.95"))
        ));
        when(repository.activeCategoryTree(2L)).thenReturn(List.of(2L));
        when(repository.findByCodeIgnoreCase("ROUND10")).thenReturn(Optional.of(
                voucher(DiscountType.PERCENT, "10", null, "1000000.00", 10, 0, 1, 2L,
                        NOW.minusDays(1), NOW.plusDays(1), true)
        ));

        // Whole cart subtotal == 1,000,000.00 meets minOrderValue; discount on 100.05 at 10% = 10.005 -> 10.01 (HALF_UP)
        ApplyVoucherResponse res = service.apply("user_customer", new ApplyVoucherRequest("ROUND10"));
        assertEquals(0, new BigDecimal("1000000.00").compareTo(res.subtotalAmount()));
        assertEquals(0, new BigDecimal("10.01").compareTo(res.voucherDiscount()));
        assertEquals(0, new BigDecimal("30000").compareTo(res.shippingFee()));
        assertEquals(0, new BigDecimal("1029989.99").compareTo(res.finalTotal()));
    }
}
