package vn.soopishop.voucher;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.common.PageMeta;

import static vn.soopishop.voucher.VoucherDtos.*;

@RestController
@RequestMapping("/api/v1/admin/vouchers")
@PreAuthorize("hasRole('ADMIN')")
public class AdminVoucherController {
    private final VoucherService vouchers;

    public AdminVoucherController(VoucherService vouchers) {
        this.vouchers = vouchers;
    }

    @GetMapping
    public ApiResponse<VoucherPage> list(
            @RequestParam(defaultValue = "") String query,
            @RequestParam(required = false) Boolean active,
            @RequestParam(required = false) DiscountType discountType,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        VoucherPage result = vouchers.list(query, active, discountType, page, size);
        return ApiResponse.ok(
                "Lấy danh sách voucher thành công",
                result,
                PageMeta.of(result.page(), result.size(), result.totalElements(), "createdAt,desc")
        );
    }

    @GetMapping("/{id}")
    public ApiResponse<VoucherAdminView> get(@PathVariable long id) {
        return ApiResponse.ok("Lấy thông tin voucher thành công", vouchers.get(id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<VoucherAdminView> create(@Valid @RequestBody VoucherInput input) {
        return ApiResponse.ok("Tạo voucher thành công", vouchers.create(input));
    }

    @PutMapping("/{id}")
    public ApiResponse<VoucherAdminView> update(@PathVariable long id, @Valid @RequestBody VoucherInput input) {
        return ApiResponse.ok("Cập nhật voucher thành công", vouchers.update(id, input));
    }

    @PatchMapping("/{id}/status")
    public ApiResponse<VoucherAdminView> updateStatus(
            @PathVariable long id,
            @Valid @RequestBody VoucherStatusRequest body
    ) {
        return ApiResponse.ok("Cập nhật trạng thái voucher thành công", vouchers.updateStatus(id, body.active()));
    }
}
