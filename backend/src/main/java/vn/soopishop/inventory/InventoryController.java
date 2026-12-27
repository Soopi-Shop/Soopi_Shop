package vn.soopishop.inventory;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.common.PageMeta;
import vn.soopishop.inventory.InventoryDtos.InventorySkuPage;
import vn.soopishop.inventory.InventoryDtos.InventorySkuSort;
import vn.soopishop.inventory.InventoryDtos.InventoryTransactionPage;
import vn.soopishop.inventory.InventoryDtos.StockAdjustmentRequest;
import vn.soopishop.inventory.InventoryDtos.StockInRequest;
import vn.soopishop.inventory.InventoryDtos.StockMutationResult;

/**
 * Staff/Admin Inventory Management API (BF-07 / FR-INV-01..04).
 */
@RestController
@RequestMapping("/api/v1/inventory")
@PreAuthorize("hasAnyRole('STAFF', 'ADMIN')")
public class InventoryController {

    private final InventoryService inventory;

    public InventoryController(InventoryService inventory) {
        this.inventory = inventory;
    }

    @GetMapping("/skus")
    public ApiResponse<InventorySkuPage> listSkus(
            Authentication auth,
            @RequestParam(defaultValue = "") String query,
            @RequestParam(defaultValue = "ALL") String stockFilter,
            @RequestParam(required = false) Boolean activeOnly,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        InventorySkuSort resolvedSort = InventorySkuSort.parse(sort);
        InventorySkuPage result = inventory.listSkus(auth.getName(), query, stockFilter, activeOnly, sort, page, size);
        return ApiResponse.ok(
                "Lấy danh sách tồn kho thành công",
                result,
                PageMeta.of(result.page(), result.size(), result.totalElements(), resolvedSort.metaValue())
        );
    }

    @PostMapping("/stock-in")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<StockMutationResult> stockIn(
            Authentication auth,
            @Valid @RequestBody StockInRequest request) {
        return ApiResponse.ok("Nhập kho thành công", inventory.stockIn(auth.getName(), request));
    }

    @PostMapping("/adjustments")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<StockMutationResult> adjustStock(
            Authentication auth,
            @Valid @RequestBody StockAdjustmentRequest request) {
        return ApiResponse.ok("Điều chỉnh kiểm kê kho thành công", inventory.adjustStock(auth.getName(), request));
    }

    @GetMapping("/transactions")
    public ApiResponse<InventoryTransactionPage> listTransactions(
            Authentication auth,
            @RequestParam(required = false) Long variantId,
            @RequestParam(defaultValue = "") String query,
            @RequestParam(defaultValue = "") String transactionType,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        InventoryTransactionPage result = inventory.listTransactions(
                auth.getName(), variantId, query, transactionType, page, size);
        return ApiResponse.ok(
                "Lấy nhật ký biến động kho thành công",
                result,
                PageMeta.of(result.page(), result.size(), result.totalElements(), "createdAt,desc")
        );
    }
}
