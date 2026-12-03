package vn.soopishop.common;

import org.springframework.http.HttpStatus;

/** Error Code Catalog — SOOPI-API-CON-01 v1.2, Bảng 46. Add codes here as features land. */
public enum ErrorCode {
    VALIDATION_ERROR(HttpStatus.BAD_REQUEST, "Dữ liệu đầu vào không hợp lệ"),
    AUTH_UNAUTHORIZED(HttpStatus.UNAUTHORIZED, "Vui lòng đăng nhập để thực hiện thao tác này"),
    AUTH_TOKEN_EXPIRED(HttpStatus.UNAUTHORIZED, "Phiên đăng nhập đã hết hạn"),
    WEBHOOK_INVALID_SIGNATURE(HttpStatus.UNAUTHORIZED, "Chữ ký xác thực Clerk Webhook không hợp lệ"),
    AUTH_ACCOUNT_LOCKED(HttpStatus.FORBIDDEN, "Tài khoản đang bị khóa trên hệ thống, vui lòng liên hệ hỗ trợ"),
    AUTH_FORBIDDEN(HttpStatus.FORBIDDEN, "Bạn không có quyền truy cập chức năng này"),
    AUTH_USER_NOT_SYNCED(HttpStatus.SERVICE_UNAVAILABLE, "Tài khoản đang được đồng bộ, vui lòng thử lại sau giây lát"),
    ORDER_NOT_FOUND(HttpStatus.NOT_FOUND, "Không tìm thấy đơn hàng"),
    ORDER_INVALID_TRANSITION(HttpStatus.CONFLICT, "Chuyển đổi trạng thái đơn hàng không hợp lệ"),
    ORDER_CANCELLATION_NOT_ALLOWED(HttpStatus.CONFLICT, "Đơn hàng không thể hủy ở trạng thái hiện tại"),
    PAYMENT_NOT_FOUND(HttpStatus.NOT_FOUND, "Không tìm thấy giao dịch thanh toán"),
    PAYMENT_INVALID_STATE(HttpStatus.CONFLICT, "Giao dịch thanh toán không hợp lệ ở trạng thái hiện tại"),
    PAYMENT_PROVIDER_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, "Cổng thanh toán hiện không khả dụng"),
    PAYMENT_INVALID_SIGNATURE(HttpStatus.UNAUTHORIZED, "Chữ ký phản hồi thanh toán không hợp lệ"),
    // Not in catalog v1.2 yet (proposed for v1.3): unknown route, so it does not fall into SYS_INTERNAL_ERROR.
    SYS_NOT_FOUND(HttpStatus.NOT_FOUND, "Không tìm thấy đường dẫn yêu cầu"),
    SYS_METHOD_NOT_ALLOWED(HttpStatus.METHOD_NOT_ALLOWED, "Phương thức HTTP không được hỗ trợ cho đường dẫn này"),
    SYS_CONCURRENCY_CONFLICT(HttpStatus.CONFLICT, "Hệ thống đang bận xử lý giao dịch đồng thời, vui lòng thử lại"),
    SYS_INTERNAL_ERROR(HttpStatus.INTERNAL_SERVER_ERROR, "Đã có lỗi hệ thống, vui lòng thử lại sau");

    private final HttpStatus status;
    private final String defaultMessage;

    ErrorCode(HttpStatus status, String defaultMessage) {
        this.status = status;
        this.defaultMessage = defaultMessage;
    }

    public HttpStatus status() {
        return status;
    }

    public String defaultMessage() {
        return defaultMessage;
    }
}
