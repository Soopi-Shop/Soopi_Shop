# N1-35 — Quản lý và áp dụng voucher

## API và phân quyền

- `GET /api/v1/admin/vouchers`: tìm kiếm, lọc trạng thái, phân trang; ADMIN.
- `GET /api/v1/admin/vouchers/{id}`: chi tiết; ADMIN.
- `POST /api/v1/admin/vouchers`: tạo, trả `201 Created`; ADMIN.
- `PUT /api/v1/admin/vouchers/{id}`: cập nhật; ADMIN.
- `PATCH /api/v1/admin/vouchers/{id}/status`: bật/tắt; ADMIN.
- `POST /api/v1/cart/apply-voucher`: CUSTOMER; body chỉ có `voucherCode`.

Endpoint áp mã đọc giá và số lượng từ giỏ trong DB. Không nhận tổng tiền hoặc
danh mục từ client. Kết quả gồm `voucher`, `subtotalAmount`, `voucherDiscount`,
`shippingFee`, `finalTotal`; áp mã không tăng `used_count` hoặc lưu mã vào giỏ.

## Quy tắc tính tiền trong bản sửa review

- Giỏ có biến thể, sản phẩm, danh mục hoặc thương hiệu ngừng hoạt động bị từ chối
  với HTTP 422 `CART_ITEM_INACTIVE`; không âm thầm bỏ các món đó khỏi tổng.
- Voucher giới hạn danh mục bao gồm danh mục gốc và các danh mục con đang hoạt
  động, chỉ đi qua các nhánh đang hoạt động. Không có món phù hợp trả
  `VOUCHER_CATEGORY_MISMATCH`.
- `minOrderValue` xét tổng toàn giỏ trước giảm. Phí giao hàng tạm tính cũng dựa
  trên tổng đó: miễn phí từ 2.000.000đ, dưới ngưỡng là 30.000đ.
- PERCENT tính trên tổng hàng đủ điều kiện, làm tròn HALF_UP tới hai chữ số rồi
  áp `maxDiscountAmount`. FIXED cũng không được vượt tổng hàng đủ điều kiện.
- Ví dụ: phụ kiện 100.000đ + GPU 20.000.000đ, voucher phụ kiện 10% giảm 10.000đ;
  voucher phụ kiện FIXED 500.000đ chỉ giảm 100.000đ.
- Các quy tắc phạm vi giảm giá trên là quyết định triển khai của bản sửa review,
  cần đối chiếu khi hợp nhất API Contract (bản contract không có trong checkout).

## Transaction và checkout N1-38

- `apply` dùng transaction chỉ đọc REPEATABLE READ để các điều kiện dùng cùng
  snapshot. Đây là báo giá tạm, không giữ chỗ lượt dùng.
- `update` khóa riêng dòng voucher bằng `FOR UPDATE OF v` trước khi kiểm tra
  `usageLimit >= usedCount`; `perUserLimit` không được lớn hơn `usageLimit`.
- Checkout phải đọc lại giỏ, giá, trạng thái hàng, hiệu lực/phạm vi voucher và
  giới hạn tổng/theo khách. Việc tạo đơn và tăng lượt dùng phải nằm trong cùng
  transaction, có khóa/điều kiện cập nhật phù hợp; không tin báo giá từ client.
- Khi gọi nội bộ cần bảo đảm người dùng CUSTOMER/ACTIVE. Luồng HTTP hiện kiểm
  tra qua security/controller. Không gọi hàm có thể provision user bên trong
  transaction chỉ đọc; provision phải hoàn tất trước bước tính báo giá.
- `OrderRepository.restoreVoucherUsage` khi hủy đơn giữ nguyên.

## Tích hợp frontend N1-34

- `VoucherApplyBox` nhận `applied`, `onApplied`, `onCleared`. Component cha quản
  lý báo giá đang áp. Khi giỏ/giá thay đổi, cha phải xóa hoặc lấy lại báo giá;
  có thể dùng cart revision làm React `key` để hủy vòng đời yêu cầu cũ.
- Thử mã khác thất bại vẫn giữ hiển thị mã đang áp. Sửa ô nhập xóa lỗi cũ;
  thay `applied` đồng bộ ô nhập; gỡ mã vô hiệu hóa kết quả đang chờ.
- Form quản trị chọn danh mục qua `GET /api/v1/categories`, kiểm tra đầu vào
  trước khi gửi và vẫn dựa vào backend để xác thực cuối cùng.

## Phạm vi và quyết định review

- Chưa bổ sung `GET /api/v1/staff/vouchers`: cần xác nhận phạm vi của
  API-ADM-VCH-01 với contract/team. Không mở quyền STAFF trên endpoint ADMIN.
- Chưa khóa đổi mã voucher đã dùng vì cần chốt quy tắc quản trị/lịch sử.
- Giữ cập nhật phân trang có điều kiện trong render: sau khi chỉnh `page`,
  điều kiện không còn đúng. Chuyển sang effect tạo cảnh báo
  `react/set-state-in-effect` của linter repo. Có test danh sách giảm số trang.
- Giữ Testcontainers bắt buộc có Docker như `UserAccountPostgresTest`;
  CI kiểm tra rõ suite voucher không bị skip. Test service chạy qua Spring
  transaction proxy, bao gồm snapshot và race với checkout trên PostgreSQL 16.

## Kiểm tra

```text
cd backend
mvnw.cmd -B verify

cd ../frontend
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

Yêu cầu JDK 21 và Docker đang chạy cho backend. Nếu `JAVA_HOME` trỏ tới JDK cũ,
cập nhật biến trong terminal chạy test tới bản JDK 21 đã cài.
