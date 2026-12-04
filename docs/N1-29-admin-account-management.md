# N1-29 — Quản lý tài khoản Admin/Staff

## Phạm vi

- Trang `/admin/users`: danh sách người dùng, tìm theo tên/email/số điện thoại, lọc vai trò/trạng thái, phân trang.
- Chỉ Admin đang hoạt động được xem và thay đổi tài khoản; quyền lấy từ `users`, không lấy từ Clerk metadata.
- Khóa/mở khóa và gán `CUSTOMER`, `STAFF`, `ADMIN` đều yêu cầu xác nhận trên giao diện.
- Không tạo/xóa tài khoản hoặc quản lý mật khẩu tại đây; đăng ký và xác thực vẫn qua Clerk.
- Không cần migration mới.

## API

Base URL: `/api/v1/admin/users`. Mọi endpoint yêu cầu `Authorization: Bearer <Clerk JWT>`.

| Method | Path | Dữ liệu | Kết quả |
| --- | --- | --- | --- |
| GET | `/` | `query`, `role`, `status`, `page`, `size` | Trang tài khoản |
| PATCH | `/{id}/role` | `{"role":"STAFF"}` | Tài khoản sau cập nhật |
| PATCH | `/{id}/status` | `{"status":"LOCKED"}` hoặc `{"status":"ACTIVE"}` | Tài khoản sau cập nhật |

`GET` dùng đường dẫn không có dấu `/` cuối: `/api/v1/admin/users`.

- `page` bắt đầu từ 0, mặc định 0; `size` từ 1 đến 100, mặc định 20.
- `query` tối đa 150 ký tự, tìm chuỗi con không phân biệt hoa/thường; `%` và `_` là ký tự thường.
- Bỏ qua `role`/`status` nếu muốn lấy mọi giá trị.
- Sắp xếp cố định `created_at DESC, id DESC`.
- Response theo `ApiResponse`: danh sách trong `data.items`, metadata gồm `page`, `size`, `totalElements`, `totalPages`.
- Mỗi tài khoản gồm `id`, `clerkUserId`, `fullName`, `email`, `phone`, `role`, `status`, `createdAt`, `updatedAt`.

## Quy tắc cập nhật

- Đổi role giữ nguyên status; đổi status giữ nguyên role. Gửi lại cùng giá trị không tạo cập nhật thừa.
- Không tự khóa tài khoản đang sử dụng: `409 USER_SELF_LOCK_NOT_ALLOWED`.
- Không khóa/hạ quyền Admin hoạt động cuối cùng: `409 USER_LAST_ADMIN_REQUIRED`.
- Có thể tự hạ quyền khi còn Admin hoạt động khác; giao diện cảnh báo và kiểm tra lại `/users/me` sau thao tác.
- Không tìm thấy tài khoản: `404 USER_NOT_FOUND`; enum/body/phân trang sai: `400 VALIDATION_ERROR`.
- Role/status chỉ chấp nhận tên giá trị đúng như API; không chấp nhận số thứ tự enum (ví dụ `role: 2` hoặc `status: 1`).
- Giao dịch cập nhật dùng PostgreSQL transaction advisory lock `291029`, khóa hàng và kiểm tra lại quyền người thực hiện sau khi chờ khóa. Các thay đổi quản trị được tuần tự hóa giữa các instance ứng dụng.
- Cơ chế bảo vệ Admin cuối cùng áp dụng cho các API quản trị này; không chặn sự kiện xóa tài khoản từ Clerk hoặc sửa dữ liệu trực tiếp ngoài ứng dụng.
- JWT còn hạn vẫn chịu role/status mới ở request tiếp theo. Khóa tại ứng dụng không xóa phiên Clerk; API cần đăng nhập từ chối tài khoản `LOCKED`.
- Webhook cập nhật hồ sơ giữ nguyên role/status; sự kiện `user.deleted` vẫn khóa tài khoản theo cơ chế hiện có.

## Kiểm thử tự động

- Backend: `./mvnw verify` trong `backend` (Windows: `.\mvnw.cmd verify`, Java 21).
- Frontend: `npm ci`, `npm test`, `npm run lint`, `npm run build` trong `frontend`.
- Backend kiểm tra ma trận quyền trên endpoint thật, body không hợp lệ, hiệu lực role/status với cùng JWT, tự khóa, Admin cuối cùng, kiểm tra lại actor, và tính idempotent.
- Frontend kiểm tra quyền truy cập trang, xác nhận/hủy, khóa/mở khóa, lỗi Admin cuối cùng, bộ lọc/phân trang và chặn gửi request khi không có token.
- Test backend hiện dùng database/JWT mock; test tương tác frontend dùng jsdom, không thay thế nghiệm thu với Clerk/PostgreSQL và trình duyệt thật.

## Nghiệm thu tích hợp

Dùng database phát triển/UAT và tài khoản Clerk thực đã đồng bộ. Không dùng `user_seed_*` làm tài khoản đăng nhập Clerk.

1. Admin mở `/admin/users`, tìm/lọc và chuyển trang; kiểm tra trạng thái tải, rỗng, lỗi và nút tải lại.
2. Chọn đổi quyền rồi hủy: không có PATCH. Xác nhận: role mới hiển thị sau tải lại.
3. Customer gọi GET/PATCH Admin nhận 403; Guest nhận 401; Staff mở trực tiếp `/admin/users` bị chặn, gọi API cũng nhận 403.
4. Khóa tài khoản khác; tài khoản đó dùng JWT cũ gọi API cần đăng nhập nhận `403 AUTH_ACCOUNT_LOCKED`. Mở khóa rồi gọi lại thành công.
5. Admin tự khóa bị chặn; Admin cuối cùng tự hạ quyền bị chặn. Khi có hai Admin hoạt động, tự hạ quyền thành công và mất quyền vào khu vực Admin.
6. Hai Admin đồng thời hạ quyền nhau: tối đa một thay đổi thành công; người đã bị hạ quyền không thể tiếp tục thay đổi người còn lại.
7. Gửi webhook hồ sơ cập nhật sau khi gán role/khóa; bảo đảm role/status không bị ghi đè.
8. Kiểm tra trên desktop/mobile: bảng cuộn ngang trong vùng bảng, bộ lọc xuống dòng, hộp xác nhận đọc được và thao tác được bằng bàn phím.
