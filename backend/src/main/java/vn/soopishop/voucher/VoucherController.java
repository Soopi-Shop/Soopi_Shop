package vn.soopishop.voucher;

import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import vn.soopishop.common.ApiResponse;

import static vn.soopishop.voucher.VoucherDtos.*;

@RestController
@RequestMapping("/api/v1/cart")
public class VoucherController {
    private final VoucherService vouchers;

    public VoucherController(VoucherService vouchers) {
        this.vouchers = vouchers;
    }

    @PostMapping("/apply-voucher")
    @PreAuthorize("hasRole('CUSTOMER')")
    public ApiResponse<ApplyVoucherResponse> apply(
            @Valid @RequestBody ApplyVoucherRequest request,
            Authentication auth
    ) {
        return ApiResponse.ok("Áp dụng mã giảm giá thành công", vouchers.apply(auth.getName(), request));
    }
}
