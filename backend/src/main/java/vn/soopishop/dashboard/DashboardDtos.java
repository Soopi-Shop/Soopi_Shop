package vn.soopishop.dashboard;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Admin/Staff Dashboard summary contracts — API-ADM-DASH-01 (BF-08, FR-OMS-04, BR-OMS-02). */
public final class DashboardDtos {
    private DashboardDtos() {}

    public record StatusCount(String status, long count) {}

    public record DailyRevenuePoint(LocalDate date, BigDecimal revenue, long completedOrders) {}

    public record TopSellingItem(
            long productId,
            long variantId,
            String productName,
            String variantName,
            String sku,
            long totalQuantitySold,
            BigDecimal totalRevenue,
            int currentStock) {}

    public record LowStockVariant(
            long variantId,
            long productId,
            String productName,
            String variantName,
            String sku,
            int stockQuantity,
            int lowStockThreshold,
            BigDecimal salePrice) {}

    public record FilterRange(LocalDate from, LocalDate to, int topLimit, int lowStockLimit) {}

    public record DashboardSummary(
            BigDecimal totalRevenue,
            long completedOrders,
            long totalOrders,
            BigDecimal averageOrderValue,
            List<StatusCount> ordersByStatus,
            List<DailyRevenuePoint> revenueByDate,
            List<TopSellingItem> topSellingProducts,
            long lowStockTotalCount,
            List<LowStockVariant> lowStockVariants,
            FilterRange filter,
            boolean readOnly) {}
}
