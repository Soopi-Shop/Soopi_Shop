package vn.soopishop.dashboard;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.dashboard.DashboardDtos.DailyRevenuePoint;
import vn.soopishop.dashboard.DashboardDtos.DashboardSummary;
import vn.soopishop.dashboard.DashboardDtos.FilterRange;
import vn.soopishop.dashboard.DashboardDtos.LowStockVariant;
import vn.soopishop.dashboard.DashboardDtos.StatusCount;
import vn.soopishop.dashboard.DashboardDtos.TopSellingItem;
import vn.soopishop.dashboard.DashboardRepository.RevenueTotals;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

/**
 * Dashboard revenue & order analytics service (BF-08, FR-OMS-04, BR-OMS-02, N1-42).
 *
 * <p>Accessible to {@code ADMIN} and {@code STAFF} (read-only). Only {@code COMPLETED} orders contribute
 * to realized revenue and top-selling statistics.</p>
 */
@Service
public class DashboardService {

    public static final int DEFAULT_TOP_LIMIT = 5;
    public static final int MAX_TOP_LIMIT = 20;
    public static final int DEFAULT_LOW_STOCK_LIMIT = 10;
    public static final int MAX_LOW_STOCK_LIMIT = 50;

    static final List<String> ORDER_STATUSES = List.of(
            "PENDING", "CONFIRMED", "PROCESSING", "SHIPPING", "COMPLETED", "CANCELLED");

    private static final BigDecimal ZERO = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final DashboardRepository repository;
    private final UserAccountService accounts;

    public DashboardService(DashboardRepository repository, UserAccountService accounts) {
        this.repository = repository;
        this.accounts = accounts;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public DashboardSummary summary(String clerkUserId, LocalDate from, LocalDate to,
                                    Integer topLimitParam, Integer lowStockLimitParam) {
        User actor = operator(clerkUserId);

        validateDateBounds(from, "from");
        validateDateBounds(to, "to");
        if (from != null && to != null && from.isAfter(to)) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "Ngày bắt đầu không được lớn hơn ngày kết thúc",
                    Map.of("field", "from"));
        }

        int topLimit = topLimitParam == null ? DEFAULT_TOP_LIMIT : topLimitParam;
        if (topLimit < 1 || topLimit > MAX_TOP_LIMIT) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "topLimit phải nằm trong khoảng từ 1 đến " + MAX_TOP_LIMIT,
                    Map.of("field", "topLimit"));
        }

        int lowStockLimit = lowStockLimitParam == null ? DEFAULT_LOW_STOCK_LIMIT : lowStockLimitParam;
        if (lowStockLimit < 1 || lowStockLimit > MAX_LOW_STOCK_LIMIT) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "lowStockLimit phải nằm trong khoảng từ 1 đến " + MAX_LOW_STOCK_LIMIT,
                    Map.of("field", "lowStockLimit"));
        }

        OffsetDateTime fromInclusive = from == null
                ? null
                : from.atStartOfDay(VIETNAM_ZONE).toOffsetDateTime();
        OffsetDateTime toExclusive = to == null
                ? null
                : to.plusDays(1).atStartOfDay(VIETNAM_ZONE).toOffsetDateTime();

        RevenueTotals totals = repository.completedRevenueTotals(fromInclusive, toExclusive);
        BigDecimal totalRevenue = scale(totals.totalRevenue());
        long completedOrders = totals.completedOrders();
        BigDecimal averageOrderValue = completedOrders == 0
                ? ZERO
                : totalRevenue.divide(BigDecimal.valueOf(completedOrders), 2, RoundingMode.HALF_UP);

        Map<String, Long> rawCounts = repository.orderCountsByStatus(fromInclusive, toExclusive);
        List<StatusCount> ordersByStatus = ORDER_STATUSES.stream()
                .map(status -> new StatusCount(status, rawCounts.getOrDefault(status, 0L)))
                .toList();
        long totalOrders = ordersByStatus.stream().mapToLong(StatusCount::count).sum();

        List<DailyRevenuePoint> revenueByDate = repository.completedRevenueByDate(fromInclusive, toExclusive).stream()
                .map(point -> new DailyRevenuePoint(point.date(), scale(point.revenue()), point.completedOrders()))
                .toList();

        List<TopSellingItem> topSelling = repository.topSellingProducts(fromInclusive, toExclusive, topLimit).stream()
                .map(item -> new TopSellingItem(
                        item.productId(), item.variantId(), item.productName(), item.variantName(),
                        item.sku(), item.totalQuantitySold(), scale(item.totalRevenue()), item.currentStock()))
                .toList();

        long lowStockTotalCount = repository.countLowStockVariants();
        List<LowStockVariant> lowStockVariants = repository.findLowStockVariants(lowStockLimit).stream()
                .map(v -> new LowStockVariant(
                        v.variantId(), v.productId(), v.productName(), v.variantName(),
                        v.sku(), v.stockQuantity(), v.lowStockThreshold(), scale(v.salePrice())))
                .toList();

        return new DashboardSummary(
                totalRevenue,
                completedOrders,
                totalOrders,
                averageOrderValue,
                ordersByStatus,
                revenueByDate,
                topSelling,
                lowStockTotalCount,
                lowStockVariants,
                new FilterRange(from, to, topLimit, lowStockLimit),
                actor.getRole() == User.Role.STAFF);
    }

    private User operator(String clerkUserId) {
        User user = accounts.loadOrProvision(clerkUserId);
        if (user.getRole() != User.Role.ADMIN && user.getRole() != User.Role.STAFF) {
            throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        }
        return user;
    }

    private static void validateDateBounds(LocalDate date, String field) {
        if (date != null && (date.getYear() < 2000 || date.getYear() > 2100)) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "Ngày lọc phải nằm trong khoảng năm 2000 đến 2100",
                    Map.of("field", field));
        }
    }

    private static BigDecimal scale(BigDecimal value) {
        return value == null ? ZERO : value.setScale(2, RoundingMode.HALF_UP);
    }
}
