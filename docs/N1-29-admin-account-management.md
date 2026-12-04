# N1-29 — Quản lý tài khoản Admin/Staff

## Phạm vi

- Trang `/admin/users`: danh sách người dùng, tìm theo tên/email/số điện thoại, lọc vai trò/trạng thái, phân trang.
- Chỉ Admin đang hoạt động được xem và thay đổi tài khoản; quyền lấy từ `users`, không lấy từ Clerk metadata.
- Khóa/mở khóa và gán `CUSTOMER`, `STAFF`, `ADMIN` đều yêu cầu xác nhận trên giao diện.
- Không tạo/xóa tài khoản hoặc quản lý mật khẩu tại đây; đăng ký và xác thực vẫn qua Clerk.
- Migration `V3__clerk_user_deletions.sql` lưu dấu xóa từ Clerk, kể cả khi webhook xóa đến trước khi user được đồng bộ. Không thay đổi migration V1/V2.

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
- Mỗi tài khoản gồm `id`, `clerkUserId`, `fullName`, `email`, `phone`, `role`, `status`, `createdAt`, `updatedAt`, `clerkDeletedAt` (null nếu chưa nhận sự kiện xóa).
- GET chạy trong transaction REPEATABLE READ: COUNT và SELECT cùng snapshot dù có tạo/sửa user đồng thời. Khi danh sách co lại, giao diện tự lùi về trang cuối hợp lệ, hoặc trang 0 nếu kết quả rỗng.

## Quy tắc cập nhật

- Đổi role giữ nguyên status; đổi status giữ nguyên role. Gửi lại cùng giá trị không tạo cập nhật thừa.
- Không tự khóa tài khoản đang sử dụng: `409 USER_SELF_LOCK_NOT_ALLOWED`.
- Không khóa/hạ quyền Admin hoạt động cuối cùng: `409 USER_LAST_ADMIN_REQUIRED`.
- Có thể tự hạ quyền khi còn Admin hoạt động khác; giao diện cảnh báo, dừng tải danh sách Admin và kiểm tra lại `/users/me` sau thao tác, tránh lỗi 403 thoáng qua.
- Không tìm thấy tài khoản: `404 USER_NOT_FOUND`; enum/body/phân trang sai: `400 VALIDATION_ERROR`.
- Role/status chỉ chấp nhận tên giá trị đúng như API; không chấp nhận số thứ tự enum (ví dụ `role: 2` hoặc `status: 1`).
- Giao dịch cập nhật dùng PostgreSQL transaction advisory lock `291029`, khóa hàng và kiểm tra lại quyền người thực hiện sau khi chờ khóa. Các thay đổi quản trị được tuần tự hóa giữa các instance ứng dụng.
- Cơ chế bảo vệ Admin cuối cùng áp dụng cho API quản trị. `user.deleted` luôn khóa tài khoản vì danh tính đã bị xóa; dùng chung advisory lock `291029` với gán quyền/khóa/mở khóa và đồng bộ hồ sơ. Nếu xóa Admin hoạt động cuối cùng, ghi WARN `SECURITY_LAST_ADMIN_DELETED` kèm ID và đường dẫn khôi phục bên dưới.
- JWT còn hạn vẫn chịu role/status mới ở request tiếp theo. Khóa tại ứng dụng không xóa phiên Clerk; API cần đăng nhập từ chối tài khoản `LOCKED`.
- Webhook cập nhật hồ sơ giữ nguyên role/status. Dấu xóa có tính idempotent, không bị xóa bởi webhook đến muộn hoặc JIT. Token của danh tính đã xóa bị từ chối, kể cả khi ai đó sửa status thành ACTIVE trực tiếp trong DB.
- Tài khoản có `clerkDeletedAt` hiển thị “Đã xóa trên Clerk”; chặn đổi quyền/mở khóa bằng `409 USER_DELETED_ON_CLERK`. Cả frontend lẫn backend đều chặn thao tác.

## Kiểm thử tự động

- Backend: `./mvnw clean verify` trong `backend` (Windows: `.\mvnw.cmd clean verify`, Java 21); cần Docker cho các test PostgreSQL/Testcontainers, không tự bỏ qua nếu thiếu Docker.
- Frontend: `npm ci`, `npm test`, `npm run lint`, `npm run build` trong `frontend`.
- Backend kiểm tra ma trận quyền trên endpoint thật, body không hợp lệ, hiệu lực role/status với cùng JWT, tự khóa, Admin cuối cùng, kiểm tra lại actor, và tính idempotent.
- Frontend kiểm tra quyền truy cập trang, xác nhận/hủy, khóa/mở khóa, lỗi Admin cuối cùng, bộ lọc/phân trang và chặn gửi request khi không có token.
- `UserAccountPostgresTest` chạy migration thật và transaction Spring trên PostgreSQL 16: xóa Admin cuối cùng, dấu xóa trước user.created, webhook đến muộn, JIT đang fetch khi xóa, giữ role/status và snapshot phân trang, xóa/đổi quyền đồng thời. API AuthN/AuthZ dùng JWT mock; frontend dùng jsdom. Vẫn cần nghiệm thu Clerk và trình duyệt thật.

## Khôi phục khi Admin cuối cùng bị xóa trên Clerk

1. Tìm cảnh báo `SECURITY_LAST_ADMIN_DELETED` trong log. Tài khoản đã xóa vẫn phải LOCKED; không xóa dấu xóa hoặc mở lại tài khoản đó.
2. Tạo/đăng nhập một tài khoản Clerk thực khác và để webhook/JIT đồng bộ vào `users`. Người vận hành có quyền DB xác minh đúng chủ tài khoản và tài khoản vẫn tồn tại trên Clerk Console.
3. Thay `user_REPLACE_WITH_VERIFIED_LIVE_ID` bằng ID Clerk vừa xác minh rồi chạy SQL dưới đây. Transaction dùng cùng khóa với API/webhook; từ chối nếu tài khoản không tồn tại trong DB hoặc đã có dấu xóa.

```sql
BEGIN;
SELECT pg_advisory_xact_lock(291029);
DO $$
DECLARE promoted_id BIGINT;
BEGIN
    UPDATE users u
       SET role = 'ADMIN', status = 'ACTIVE', updated_at = NOW()
     WHERE u.clerk_user_id = 'user_REPLACE_WITH_VERIFIED_LIVE_ID'
       AND NOT EXISTS (
           SELECT 1 FROM clerk_user_deletions d WHERE d.clerk_user_id = u.clerk_user_id
       )
    RETURNING u.id INTO promoted_id;
    IF promoted_id IS NULL THEN
        RAISE EXCEPTION 'Không có tài khoản Clerk hợp lệ để khôi phục';
    END IF;
END $$;
COMMIT;
```

4. Với tài khoản mới, kiểm tra `/users/me` trả ADMIN/ACTIVE và `/admin/users` truy cập được. Giữ nguyên dấu xóa của tài khoản cũ.

Dấu xóa được ghi từ khi triển khai V3. Với các tài khoản đã bị xóa trước đó, cần đối soát với Clerk và phát lại webhook xóa hợp lệ; không suy ra mọi user LOCKED đều đã bị xóa.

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
9. Lọc ACTIVE, khóa user cuối ở trang cuối: tự trở về trang hợp lệ. Tự hạ quyền khi có Admin khác: không phát sinh GET Admin bị 403 sau PATCH thành công.
10. Xóa user trên Clerk: nhãn “Đã xóa trên Clerk”, không mở khóa/đổi quyền được. Nếu đó là Admin cuối, kiểm tra WARN và thực hiện khôi phục trên môi trường UAT theo quy trình trên.
