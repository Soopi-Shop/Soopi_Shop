package vn.soopishop.user;

import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import vn.soopishop.common.ApiResponse;
import static vn.soopishop.user.AdminUserDtos.*;

@RestController
@RequestMapping("/api/v1/admin/users")
@PreAuthorize("hasRole('ADMIN')")
public class AdminUserController {
    private final AdminUserService users;
    public AdminUserController(AdminUserService users) { this.users = users; }

    @GetMapping
    public ApiResponse<AccountPage> list(@RequestParam(defaultValue = "") String query,
            @RequestParam(required = false) User.Role role, @RequestParam(required = false) User.Status status,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok("Lấy danh sách tài khoản thành công", users.list(query, role, status, page, size));
    }

    @PatchMapping("/{id}/role")
    public ApiResponse<Account> role(@PathVariable long id, @Valid @RequestBody RoleRequest body, Authentication auth) {
        return ApiResponse.ok("Cập nhật vai trò thành công", users.changeRole(auth.getName(), id, User.Role.valueOf(body.role())));
    }

    @PatchMapping("/{id}/status")
    public ApiResponse<Account> status(@PathVariable long id, @Valid @RequestBody StatusRequest body, Authentication auth) {
        return ApiResponse.ok("Cập nhật trạng thái thành công", users.changeStatus(auth.getName(), id, User.Status.valueOf(body.status())));
    }
}
