package vn.soopishop.user;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.regex.Pattern;

public final class UserProfileDtos {

    /** Vietnamese 10-digit mobile phone format after stripping spaces, dots, and hyphens: 0xxxxxxxxx or +84xxxxxxxxx. */
    private static final Pattern VN_PHONE = Pattern.compile("^(?:0|\\+84)[35789]\\d{8}$");

    private UserProfileDtos() {}

    public record UpdateProfileRequest(
            @NotBlank(message = "Họ tên không được để trống")
            @Size(max = 150, message = "Họ tên tối đa 150 ký tự")
            String fullName,
            @Size(max = 20, message = "Số điện thoại tối đa 20 ký tự")
            String phone
    ) {}

    public record AddressRequest(
            @NotBlank(message = "Tên người nhận không được để trống")
            @Size(max = 150, message = "Tên người nhận tối đa 150 ký tự")
            String recipientName,
            @NotBlank(message = "Số điện thoại người nhận không được để trống")
            @Size(max = 20, message = "Số điện thoại tối đa 20 ký tự")
            String recipientPhone,
            @NotBlank(message = "Tỉnh/Thành phố không được để trống")
            @Size(max = 100, message = "Tỉnh/Thành phố tối đa 100 ký tự")
            String province,
            @NotBlank(message = "Quận/Huyện không được để trống")
            @Size(max = 100, message = "Quận/Huyện tối đa 100 ký tự")
            String district,
            @NotBlank(message = "Phường/Xã không được để trống")
            @Size(max = 100, message = "Phường/Xã tối đa 100 ký tự")
            String ward,
            @NotBlank(message = "Địa chỉ cụ thể không được để trống")
            @Size(max = 255, message = "Địa chỉ cụ thể tối đa 255 ký tự")
            String streetAddress,
            Boolean isDefault
    ) {
        public boolean defaultSelected() {
            return Boolean.TRUE.equals(isDefault);
        }
    }

    public record AddressResponse(
            long id,
            String recipientName,
            String recipientPhone,
            String province,
            String district,
            String ward,
            String streetAddress,
            boolean isDefault,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt
    ) {}

    public static String normalizeRequiredText(String value, String field, String label, int maxLen) {
        String trimmed = value == null ? "" : value.trim();
        if (trimmed.isEmpty()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, label + " không được để trống", Map.of("field", field));
        }
        if (trimmed.length() > maxLen) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    label + " tối đa " + maxLen + " ký tự", Map.of("field", field));
        }
        return trimmed;
    }

    public static String normalizePhone(String raw, String field, boolean required) {
        if (raw == null || raw.trim().isEmpty()) {
            if (required) {
                throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                        "Số điện thoại không được để trống", Map.of("field", field));
            }
            return null;
        }
        String compact = raw.trim().replaceAll("[\\s.-]+", "");
        if (compact.length() > 20 || !VN_PHONE.matcher(compact).matches()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR,
                    "Số điện thoại không hợp lệ (ví dụ: 0901234567 hoặc +84901234567)", Map.of("field", field));
        }
        return compact;
    }
}
