package vn.soopishop.dashboard;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.dashboard.DashboardDtos.DashboardSummary;
import vn.soopishop.dashboard.DashboardDtos.StatusCount;
import vn.soopishop.dashboard.DashboardRepository.RevenueTotals;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.*;

class DashboardServiceTest {

    DashboardRepository repo;
    UserAccountService accounts;
    DashboardService service;

    @BeforeEach
    void setup() {
        repo = mock(DashboardRepository.class);
        accounts = mock(UserAccountService.class);
        service = new DashboardService(repo, accounts);

        when(accounts.loadOrProvision("clerk_admin")).thenReturn(user(1L, User.Role.ADMIN));
        when(accounts.loadOrProvision("clerk_staff")).thenReturn(user(2L, User.Role.STAFF));
        when(accounts.loadOrProvision("clerk_customer")).thenReturn(user(3L, User.Role.CUSTOMER));

        when(repo.completedRevenueTotals(any(), any())).thenReturn(new RevenueTotals(new BigDecimal("15000000"), 2));
        when(repo.orderCountsByStatus(any(), any())).thenReturn(Map.of("COMPLETED", 2L, "PENDING", 3L, "CANCELLED", 1L));
        when(repo.completedRevenueByDate(any(), any())).thenReturn(List.of());
        when(repo.topSellingProducts(any(), any(), anyInt())).thenReturn(List.of());
        when(repo.countLowStockVariants()).thenReturn(4L);
        when(repo.findLowStockVariants(anyInt())).thenReturn(List.of());
    }

    @Test
    void customerIsForbidden() {
        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.summary("clerk_customer", null, null, null, null));
        assertEquals(ErrorCode.AUTH_FORBIDDEN, ex.code());
        verifyNoInteractions(repo);
    }

    @Test
    void staffGetsReadOnlyTrueAndAdminGetsReadOnlyFalseWithAllSixStatusesFilled() {
        DashboardSummary staffSummary = service.summary("clerk_staff", null, null, null, null);
        assertTrue(staffSummary.readOnly());
        assertEquals(0, new BigDecimal("15000000.00").compareTo(staffSummary.totalRevenue()));
        assertEquals(0, new BigDecimal("7500000.00").compareTo(staffSummary.averageOrderValue()));
        assertEquals(2L, staffSummary.completedOrders());
        assertEquals(6L, staffSummary.totalOrders());
        assertEquals(List.of("PENDING", "CONFIRMED", "PROCESSING", "SHIPPING", "COMPLETED", "CANCELLED"),
                staffSummary.ordersByStatus().stream().map(StatusCount::status).toList());
        assertEquals(0L, staffSummary.ordersByStatus().stream()
                .filter(s -> s.status().equals("CONFIRMED")).findFirst().orElseThrow().count());
        assertEquals(4L, staffSummary.lowStockTotalCount());

        DashboardSummary adminSummary = service.summary("clerk_admin", null, null, null, null);
        assertFalse(adminSummary.readOnly());
    }

    @Test
    void zeroCompletedOrdersReturnsZeroAverageOrderValue() {
        when(repo.completedRevenueTotals(any(), any())).thenReturn(new RevenueTotals(BigDecimal.ZERO, 0));
        when(repo.orderCountsByStatus(any(), any())).thenReturn(Map.of());

        DashboardSummary summary = service.summary("clerk_admin", null, null, null, null);
        assertEquals(0, BigDecimal.ZERO.compareTo(summary.totalRevenue()));
        assertEquals(0, BigDecimal.ZERO.compareTo(summary.averageOrderValue()));
        assertEquals(0L, summary.totalOrders());
        assertEquals(6, summary.ordersByStatus().size());
    }

    @Test
    void rejectsReversedDatesOutOfRangeYearsAndInvalidLimits() {
        BusinessException reversed = assertThrows(BusinessException.class,
                () -> service.summary("clerk_admin", LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 1), null, null));
        assertEquals(ErrorCode.VALIDATION_ERROR, reversed.code());
        assertEquals("from", reversed.metadata().get("field"));

        BusinessException badYear = assertThrows(BusinessException.class,
                () -> service.summary("clerk_admin", LocalDate.of(1999, 1, 1), null, null, null));
        assertEquals(ErrorCode.VALIDATION_ERROR, badYear.code());

        BusinessException badTop = assertThrows(BusinessException.class,
                () -> service.summary("clerk_admin", null, null, 25, null));
        assertEquals("topLimit", badTop.metadata().get("field"));

        BusinessException badLowStock = assertThrows(BusinessException.class,
                () -> service.summary("clerk_admin", null, null, null, 0));
        assertEquals("lowStockLimit", badLowStock.metadata().get("field"));
        verifyNoInteractions(repo);
    }

    @Test
    void dateFilterBoundsUseVietnamTimeZone() {
        LocalDate from = LocalDate.of(2026, 12, 1);
        LocalDate to = LocalDate.of(2026, 12, 2);

        service.summary("clerk_admin", from, to, null, null);

        ZoneId vietnam = ZoneId.of("Asia/Ho_Chi_Minh");
        OffsetDateTime expectedFrom = from.atStartOfDay(vietnam).toOffsetDateTime();
        OffsetDateTime expectedTo = to.plusDays(1).atStartOfDay(vietnam).toOffsetDateTime();

        verify(repo).completedRevenueTotals(expectedFrom, expectedTo);
        verify(repo).orderCountsByStatus(expectedFrom, expectedTo);
        verify(repo).completedRevenueByDate(expectedFrom, expectedTo);
        verify(repo).topSellingProducts(expectedFrom, expectedTo, DashboardService.DEFAULT_TOP_LIMIT);
    }

    private static User user(long id, User.Role role) {
        User u = new User();
        u.setId(id);
        u.setRole(role);
        u.setStatus(User.Status.ACTIVE);
        return u;
    }
}
