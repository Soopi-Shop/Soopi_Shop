package vn.soopishop.user;

import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;

@RestController
@RequestMapping("/api/v1/users")
public class UserController {

    public record MeResponse(Long id, String clerkUserId, String fullName, String email, String phone,
                             User.Role role, User.Status status) {}

    private final UserAccountService accounts;

    public UserController(UserAccountService accounts) {
        this.accounts = accounts;
    }

    /** GET /api/v1/users/me: current profile; JIT provisioning already ran in the JWT converter. */
    @GetMapping("/me")
    public ApiResponse<MeResponse> me(Authentication auth) {
        User u = accounts.loadOrProvision(auth.getName());
        return ApiResponse.ok("Lấy thông tin người dùng thành công",
                new MeResponse(u.getId(), u.getClerkUserId(), u.getFullName(), u.getEmail(), u.getPhone(),
                        u.getRole(), u.getStatus()));
    }
}
