# N1-36 — Hồ sơ khách hàng và Sổ địa chỉ giao hàng

Tham chiếu: Schedule A21 · WBS 1.4.2.2 · BF-01 · FR-AUTH-03

## Phạm vi triển khai

- **Hồ sơ cá nhân (`/profile`):**
  - Xem thông tin tài khoản hiện tại (`GET /api/v1/users/me`): email (đồng bộ từ Clerk, chỉ đọc), vai trò, họ tên, số điện thoại.
  - Cập nhật họ tên và số điện thoại (`PATCH /api/v1/users/me`), chuẩn hóa và kiểm tra định dạng số điện thoại Việt Nam (`0xxxxxxxxx` hoặc `+84xxxxxxxxx`, đầu số `3/5/7/8/9`); giữ nguyên SĐT quốc tế cũ đồng bộ từ Clerk nếu khách chỉ đổi họ tên.
  - Migration `V6__user_profile_customized.sql` đánh dấu `users.profile_customized_at` khi khách tự sửa hồ sơ trên Soopi để webhook Clerk `user.updated` chỉ đồng bộ `email`, không ghi đè họ tên/SĐT đã sửa.
- **Sổ địa chỉ giao hàng (dành cho `CUSTOMER`, tối đa 20 địa chỉ/tài khoản — `422 USER_ADDRESS_LIMIT_EXCEEDED`):**
  - `GET /api/v1/users/me/addresses`: danh sách địa chỉ của chính khách hàng, sắp xếp địa chỉ mặc định lên đầu (`is_default DESC, updated_at DESC, id DESC`).
  - `POST /api/v1/users/me/addresses`: thêm địa chỉ mới; địa chỉ đầu tiên tự động được đặt mặc định.
  - `PUT /api/v1/users/me/addresses/{addressId}`: chỉnh sửa thông tin địa chỉ; bỏ trống `isDefault` (`null`) giữ nguyên trạng thái mặc định hiện tại.
  - `PATCH /api/v1/users/me/addresses/{addressId}/default`: chuyển địa chỉ mặc định nguyên tử (khóa dòng `users` bằng `FOR NO KEY UPDATE` rồi bỏ cờ mặc định cũ trước khi gán mới để tôn trọng unique index `uq_user_addresses_default_per_user`).
  - `DELETE /api/v1/users/me/addresses/{addressId}`: xóa địa chỉ; nếu xóa địa chỉ mặc định khi còn địa chỉ khác, tự động đặt địa chỉ mới nhất còn lại làm mặc định.
- **Tích hợp Checkout (`/checkout`):**
  - `GET /api/v1/checkout/context` đọc trực tiếp `user_addresses` theo thứ tự `is_default DESC, id`; trang Checkout tự động chọn sẵn địa chỉ `isDefault = true` và có liên kết nhanh **Quản lý sổ địa chỉ** (`/profile`).
  - Mọi thao tác thay đổi địa chỉ trên `/profile` tự động invalidate query `['checkout-context', currentUserId]`.

## Bảo mật & Quy tắc kiểm tra

- Mọi endpoint xác định chủ sở hữu từ `Authentication.getName()` (Clerk JWT subject), không nhận `userId` từ client.
- Truy cập/sửa/xóa địa chỉ thuộc người dùng khác trả `404 USER_ADDRESS_NOT_FOUND`.
- Nhóm endpoint `/api/v1/users/me/addresses/**` yêu cầu `@PreAuthorize("hasRole('CUSTOMER')")`; tài khoản chưa đăng nhập trả `401 AUTH_UNAUTHORIZED`, `STAFF`/`ADMIN` trả `403 AUTH_FORBIDDEN`.
- Validate đầy đủ họ tên, tên người nhận, số điện thoại, tỉnh/thành phố, quận/huyện, phường/xã, địa chỉ cụ thể ở cả frontend và backend (`400 VALIDATION_ERROR`).

## Kiểm thử tự động

- **Backend:**
  - `UserProfileServiceTest`: chuẩn hóa SĐT, xóa SĐT, tự động mặc định địa chỉ đầu tiên, chuyển mặc định, chặn sửa địa chỉ của người khác, tự động chọn mặc định kế tiếp khi xóa.
  - `UserProfileControllerTest`: RBAC (`401` Guest, `403` Admin với sổ địa chỉ, `200`/`201` Customer), validation `400`, `404 USER_ADDRESS_NOT_FOUND`.
  - `UserProfilePostgresTest` (Testcontainers PostgreSQL 16 + Flyway): xác minh ràng buộc `uq_user_addresses_default_per_user`, cô lập đa người dùng và thứ tự trả về trên `CheckoutRepository.findAddresses`.
- **Frontend (`npm test`, `npm run lint`, `npm run build`):**
  - `frontend/tests/account-profile.test.mjs`: validate form, Guest không gọi API, cập nhật hồ sơ, CRUD + đặt mặc định sổ địa chỉ, ẩn sổ địa chỉ với Staff/Admin.
  - `frontend/tests/checkout.test.mjs`: xác minh Checkout tự động chọn sẵn địa chỉ mặc định.
