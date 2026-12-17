package vn.soopishop.user;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.user.UserController.MeResponse;
import vn.soopishop.user.UserProfileDtos.AddressRequest;
import vn.soopishop.user.UserProfileDtos.AddressResponse;
import vn.soopishop.user.UserProfileDtos.UpdateProfileRequest;

import java.util.List;

/**
 * Personal profile update and customer shipping address book (N1-36 / FR-AUTH-03).
 */
@RestController
@RequestMapping("/api/v1/users")
public class UserProfileController {

    private final UserProfileService profiles;

    public UserProfileController(UserProfileService profiles) {
        this.profiles = profiles;
    }

    @PatchMapping("/me")
    public ApiResponse<MeResponse> updateMe(Authentication auth,
                                            @Valid @RequestBody UpdateProfileRequest request) {
        return ApiResponse.ok("Cập nhật hồ sơ cá nhân thành công",
                profiles.updateProfile(auth.getName(), request));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @GetMapping("/me/addresses")
    public ApiResponse<List<AddressResponse>> listAddresses(Authentication auth) {
        return ApiResponse.ok("Lấy sổ địa chỉ giao hàng thành công",
                profiles.listAddresses(auth.getName()));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PostMapping("/me/addresses")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<AddressResponse> createAddress(Authentication auth,
                                                      @Valid @RequestBody AddressRequest request) {
        return ApiResponse.ok("Thêm địa chỉ giao hàng thành công",
                profiles.createAddress(auth.getName(), request));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PutMapping("/me/addresses/{addressId}")
    public ApiResponse<AddressResponse> updateAddress(Authentication auth,
                                                      @PathVariable long addressId,
                                                      @Valid @RequestBody AddressRequest request) {
        return ApiResponse.ok("Cập nhật địa chỉ giao hàng thành công",
                profiles.updateAddress(auth.getName(), addressId, request));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @PatchMapping("/me/addresses/{addressId}/default")
    public ApiResponse<AddressResponse> setDefaultAddress(Authentication auth,
                                                          @PathVariable long addressId) {
        return ApiResponse.ok("Thiết lập địa chỉ mặc định thành công",
                profiles.setDefaultAddress(auth.getName(), addressId));
    }

    @PreAuthorize("hasRole('CUSTOMER')")
    @DeleteMapping("/me/addresses/{addressId}")
    public ApiResponse<Void> deleteAddress(Authentication auth,
                                           @PathVariable long addressId) {
        profiles.deleteAddress(auth.getName(), addressId);
        return ApiResponse.ok("Xóa địa chỉ giao hàng thành công", null);
    }
}
