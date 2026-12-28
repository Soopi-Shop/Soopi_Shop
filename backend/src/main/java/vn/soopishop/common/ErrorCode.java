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
    USER_NOT_FOUND(HttpStatus.NOT_FOUND, "Không tìm thấy tài khoản"),
    USER_ADDRESS_NOT_FOUND(HttpStatus.NOT_FOUND, "Không tìm thấy địa chỉ giao hàng"),
    USER_ADDRESS_LIMIT_EXCEEDED(HttpStatus.UNPROCESSABLE_ENTITY, "Sổ địa chỉ đã đạt giới hạn tối đa 20 địa chỉ"),
    USER_SELF_LOCK_NOT_ALLOWED(HttpStatus.CONFLICT, "Bạn không thể tự khóa tài khoản đang sử dụng"),
    USER_LAST_ADMIN_REQUIRED(HttpStatus.CONFLICT, "Hệ thống phải còn ít nhất một Admin hoạt động"),
    USER_DELETED_ON_CLERK(HttpStatus.CONFLICT, "Tài khoản đã bị xóa trên Clerk, không thể thay đổi quyền hoặc mở khóa"),
    ORDER_NOT_FOUND(HttpStatus.NOT_FOUND, "Không tìm thấy đơn hàng"),
    CHECKOUT_CART_EMPTY(HttpStatus.CONFLICT, "Giỏ hàng đang trống"),
    CHECKOUT_ADDRESS_INVALID(HttpStatus.BAD_REQUEST, "Địa chỉ giao hàng không hợp lệ"),
    CHECKOUT_OUT_OF_STOCK(HttpStatus.CONFLICT, "Sản phẩm vừa hết hàng, vui lòng cập nhật lại giỏ hàng"),
    CHECKOUT_VOUCHER_INVALID(HttpStatus.CONFLICT, "Mã voucher không hợp lệ hoặc không còn áp dụng được"),
    CHECKOUT_IDEMPOTENCY_KEY_REQUIRED(HttpStatus.BAD_REQUEST, "Thiếu hoặc sai định dạng Idempotency-Key"),
    CHECKOUT_IDEMPOTENCY_KEY_REUSED(HttpStatus.CONFLICT, "Idempotency-Key đã được dùng cho yêu cầu khác"),
    CHECKOUT_REQUEST_IN_PROGRESS(HttpStatus.CONFLICT, "Yêu cầu đặt hàng đang được xử lý, vui lòng thử lại"),
    CHECKOUT_IDEMPOTENCY_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE,
            "Không thể xác nhận trạng thái yêu cầu đặt hàng, vui lòng thử lại"),
    CATALOG_NOT_FOUND(HttpStatus.NOT_FOUND, "Không tìm thấy dữ liệu danh mục hoặc sản phẩm"),
    CATALOG_DUPLICATE_SKU(HttpStatus.CONFLICT, "Mã SKU đã tồn tại"),
    CATALOG_DUPLICATE_VALUE(HttpStatus.CONFLICT, "Tên hoặc mã định danh đã tồn tại"),
    CATALOG_IN_USE(HttpStatus.CONFLICT, "Dữ liệu đang được sử dụng, không thể thực hiện thay đổi này"),
    MEDIA_STORAGE_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, "Chưa thể tải ảnh lên, vui lòng dùng địa chỉ ảnh hoặc thử lại sau"),
    CAT_COMPARE_INVALID_COUNT(HttpStatus.BAD_REQUEST, "Vui lòng chọn từ 2 đến 4 sản phẩm hợp lệ để so sánh"),
    CAT_COMPARE_DIFFERENT_CATEGORY(HttpStatus.UNPROCESSABLE_ENTITY, "Chỉ có thể so sánh các sản phẩm cùng danh mục"),
    CART_ITEM_NOT_FOUND(HttpStatus.NOT_FOUND, "Không tìm thấy sản phẩm trong giỏ hàng"),
    CART_EXCEEDS_STOCK(HttpStatus.CONFLICT, "Số lượng đặt vượt quá tồn kho hiện có"),
    CART_EMPTY(HttpStatus.UNPROCESSABLE_ENTITY, "Giỏ hàng của bạn đang trống"),
    CART_ITEM_INACTIVE(HttpStatus.UNPROCESSABLE_ENTITY, "Giỏ hàng có sản phẩm đã ngừng kinh doanh, vui lòng cập nhật giỏ hàng"),
    CART_LIMIT_EXCEEDED(HttpStatus.UNPROCESSABLE_ENTITY, "Giỏ hàng đã đạt giới hạn tối đa 50 loại sản phẩm"),
    ORDER_INVALID_TRANSITION(HttpStatus.CONFLICT, "Chuyển đổi trạng thái đơn hàng không hợp lệ"),
    ORDER_CANCELLATION_NOT_ALLOWED(HttpStatus.CONFLICT, "Đơn hàng không thể hủy ở trạng thái hiện tại"),
    PAYMENT_NOT_FOUND(HttpStatus.NOT_FOUND, "Không tìm thấy giao dịch thanh toán"),
    PAYMENT_INVALID_STATE(HttpStatus.CONFLICT, "Giao dịch thanh toán không hợp lệ ở trạng thái hiện tại"),
    PAYMENT_PROVIDER_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, "Cổng thanh toán hiện không khả dụng"),
    PAYMENT_INVALID_SIGNATURE(HttpStatus.UNAUTHORIZED, "Chữ ký phản hồi thanh toán không hợp lệ"),
    VOUCHER_NOT_FOUND(HttpStatus.NOT_FOUND, "Mã giảm giá không tồn tại hoặc đã ngừng áp dụng"),
    VOUCHER_CODE_ALREADY_EXISTS(HttpStatus.CONFLICT, "Mã voucher đã tồn tại"),
    VOUCHER_EXPIRED(HttpStatus.UNPROCESSABLE_ENTITY, "Mã giảm giá đã hết hạn sử dụng"),
    VOUCHER_USAGE_LIMIT_EXCEEDED(HttpStatus.UNPROCESSABLE_ENTITY, "Mã giảm giá đã hết lượt sử dụng"),
    VOUCHER_MIN_ORDER_NOT_MET(HttpStatus.UNPROCESSABLE_ENTITY, "Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã giảm giá"),
    VOUCHER_CATEGORY_MISMATCH(HttpStatus.UNPROCESSABLE_ENTITY, "Mã giảm giá không áp dụng cho danh mục sản phẩm trong giỏ hàng"),
    REV_NOT_FOUND(HttpStatus.NOT_FOUND, "Không tìm thấy đánh giá"),
    REV_NOT_VERIFIED_PURCHASE(HttpStatus.FORBIDDEN, "Bạn chỉ có thể đánh giá sản phẩm từ đơn hàng đã hoàn tất"),
    REV_ALREADY_REVIEWED(HttpStatus.CONFLICT, "Bạn đã đánh giá sản phẩm này cho đơn hàng này rồi"),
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
