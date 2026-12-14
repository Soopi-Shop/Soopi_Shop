package vn.soopishop.dashboard;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.dashboard.DashboardDtos.DashboardSummary;

import java.time.LocalDate;

/**
 * Operational revenue & order dashboard API (BF-08, N1-42):
 * <ul>
 *   <li>API-ADM-DASH-01 {@code GET /api/v1/staff/dashboard/summary} (ADMIN &amp; STAFF read-only)</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1/staff/dashboard")
public class DashboardController {

    private final DashboardService dashboard;

    public DashboardController(DashboardService dashboard) {
        this.dashboard = dashboard;
    }

    @PreAuthorize("hasAnyRole('STAFF', 'ADMIN')")
    @GetMapping("/summary")
    public ApiResponse<DashboardSummary> summary(
            Authentication auth,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) Integer topLimit,
            @RequestParam(required = false) Integer lowStockLimit) {
        return ApiResponse.ok("Lấy thống kê dashboard thành công",
                dashboard.summary(auth.getName(), from, to, topLimit, lowStockLimit));
    }
}
