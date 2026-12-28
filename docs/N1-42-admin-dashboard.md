# N1-42 — Dashboard doanh thu và đơn hàng cơ bản

Tham chiếu: Schedule A28 · WBS 1.4.4.4 · BF-08 · FR-OMS-04 · BR-OMS-02 · API-ADM-DASH-01.

## Phạm vi

- API thống kê tổng hợp chỉ đọc (`GET /api/v1/staff/dashboard/summary`) dành cho **`ADMIN`** và **`STAFF`** (chế độ Read-only theo RBAC Matrix); chặn Guest (`401`), `CUSTOMER` (`403`) và tài khoản bị khóa (`403 AUTH_ACCOUNT_LOCKED`).
- Tính toán trực tiếp từ các bảng hiện có `orders`, `order_status_history`, `order_items`, `products`, `product_variants`, `categories`, `brands` (không cần migration mới).
- **Quy tắc doanh thu (`BR-OMS-02`) & tính nhất quán dữ liệu:**
  - `totalRevenue`, `averageOrderValue`, biểu đồ `revenueByDate` và `topSellingProducts` **chỉ tính trên các đơn hàng có `orders.status = 'COMPLETED'`**; tuyệt đối không cộng đơn `PENDING`, `CONFIRMED`, `PROCESSING`, `SHIPPING`, `CANCELLED`.
  - Mốc thời gian ghi nhận doanh thu và lọc/nhóm theo kỳ cho đơn `COMPLETED` lấy theo **thời điểm chuyển sang `COMPLETED` mới nhất trong `order_status_history`** (`to_status = 'COMPLETED'`), tránh ghi nhận doanh thu sai kỳ hoặc làm biến động kỳ cũ khi đơn tạo cuối tháng trước nhưng hoàn tất đầu tháng sau. Với đơn `COMPLETED` cũ thiếu bản ghi trong `order_status_history`, hệ thống fallback xác định theo `COALESCE(orders.updated_at, orders.created_at)`.
  - Toàn bộ các truy vấn tổng hợp trong `GET /api/v1/staff/dashboard/summary` chạy trong một giao dịch chỉ đọc ở mức cô lập **`REPEATABLE READ`** (`@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)`), đảm bảo mọi chỉ số trong cùng một phản hồi (`totalRevenue`, `completedOrders`, `ordersByStatus`, `revenueByDate`, `topSellingProducts`, `lowStockVariants`) đọc từ cùng một ảnh chụp dữ liệu (MVCC snapshot).
- **Thống kê đơn hàng & kho:**
  - `totalOrders` và `ordersByStatus` lọc đồng nhất theo **`orders.created_at`** cho toàn bộ **6 trạng thái vòng đời** (`PENDING`, `CONFIRMED`, `PROCESSING`, `SHIPPING`, `COMPLETED`, `CANCELLED`), tự động điền `0` nếu trạng thái chưa phát sinh đơn. Nhờ đó tổng đơn phát sinh của kỳ trước không bị biến động khi đơn hoàn tất sang kỳ sau; giao diện trình bày gọn với 4 thẻ KPI đồng đều (`Doanh thu thực thu`, `Đơn hoàn tất trong kỳ`, `Tổng đơn phát sinh`, `SKU sắp hết / hết hàng`) kèm chú giải `InfoHint`, bộ lọc ngày `DatePicker` tiếng Việt mặc định `30 ngày gần nhất` có so sánh biến động với kỳ liền trước (cho 3 thẻ đầu), biểu đồ `Doanh thu theo ngày` (`dd/MM/yyyy`), khối `Đơn hàng theo trạng thái` và hai bảng xếp dọc (`Top linh kiện bán chạy`, `Sản phẩm sắp hết hàng`).
  - `lowStockVariants` và `lowStockTotalCount` chỉ lọc các biến thể đang hoạt động thuộc danh mục/thương hiệu/sản phẩm đang kinh doanh (`v.is_active = TRUE AND p.status <> 'INACTIVE' AND c.is_active = TRUE AND b.is_active = TRUE AND v.stock_quantity <= v.low_stock_threshold`), sắp xếp ưu tiên hết hàng (`0`) lên trước.
- **Phân quyền Frontend (`ADMIN` vs `STAFF` Read-only):**
  - Mở rộng `AuthContext` (`role`, `isStaff`, `isStaffOrAdmin`) và bổ sung guard `RequireStaffOrAdmin` cho khu vực vận hành `/admin/dashboard`, `/admin/orders`, trong khi vẫn giữ chặt `RequireAdmin` cho các trang chỉ Admin (`/admin/products`, `/admin/categories`, `/admin/brands`, `/admin/users`).
  - Với tài khoản `STAFF`: hiển thị nhãn **Chế độ chỉ xem**, ẩn toàn bộ menu và liên kết chỉnh sửa chỉ dành cho `ADMIN`.

## API

| Mã | Method & Path | Quyền | Tham số |
| --- | --- | --- | --- |
| API-ADM-DASH-01 | `GET /api/v1/staff/dashboard/summary` | `STAFF`, `ADMIN` | `from` (`YYYY-MM-DD`, giờ Việt Nam `Asia/Ho_Chi_Minh`, tùy chọn), `to` (`YYYY-MM-DD`, giờ Việt Nam `Asia/Ho_Chi_Minh`, tùy chọn), `topLimit` (`1..20`, mặc định `5`), `lowStockLimit` (`1..50`, mặc định `10`) |

### Quy tắc xác thực tham số

- `from` / `to` phải đúng định dạng ISO `YYYY-MM-DD`, năm trong khoảng `2000..2100`, và `from <= to`; sai trả `400 VALIDATION_ERROR` kèm `error.metadata.field`.
- `revenueByDate` nhóm theo ngày giờ Việt Nam (`Asia/Ho_Chi_Minh`) và giới hạn tối đa 60 ngày gần nhất có đơn hoàn tất để giữ kích thước payload ổn định.
- Mọi phương thức ghi (`POST`/`PUT`/`PATCH`/`DELETE`) trên `/api/v1/staff/dashboard/summary` đều bị từ chối (`405`).

## Kiểm thử tự động

- **Backend (`./mvnw verify`, Java 21 + Docker):**
  - `DashboardServiceTest`: chặn `CUSTOMER`, kiểm tra cờ `readOnly` cho `STAFF`/`ADMIN`, điền đủ 6 trạng thái, xử lý trường hợp 0 đơn hoàn tất (không chia cho 0), validate ngày và giới hạn.
  - `DashboardControllerTest`: RBAC (Guest `401`, Customer `403`, Locked Admin `403`, Staff/Admin `200`), lỗi ngày sai định dạng / `from > to` (`400`), chặn ghi (`405`).
  - `DashboardPostgresTest` (Testcontainers PostgreSQL 16 + Flyway thật): xác minh **BR-OMS-02** (loại bỏ đơn `PENDING`/`CONFIRMED`/`PROCESSING`/`SHIPPING`/`CANCELLED` khỏi doanh thu và top bán chạy), lọc theo khoảng ngày, và kiểm tra danh sách Low Stock loại đúng SKU/sản phẩm/danh mục ẩn.
- **Frontend (`npm test`):**
  - `frontend/tests/admin-dashboard.test.mjs`: preset ngày, `previousDateRange`, `computeTrend`, validation khoảng ngày (chặn ngày bắt đầu ở tương lai và khoảng ngày ngược), RBAC `RequireStaffOrAdmin` cho 5 vai trò/trạng thái, hiển thị gọn tiếng Việt không lộ mã nội bộ, so sánh kỳ trước và chịu lỗi truy vấn kỳ trước, phân biệt tên biến thể khi trùng tên sản phẩm trong cùng bảng, chế độ Read-only của `STAFF` ẩn link quản trị, cô lập cache theo `currentUserId`.
  - `frontend/tests/date-picker.test.mjs`: hiển thị định dạng `dd/MM/yyyy`, lưới lịch tiếng Việt bắt đầu từ thứ Hai (`T2..CN`), chọn ngày, khóa ngày ngoài `min`/`max` và nút `Hôm nay`, đổi tháng/năm, xóa, điều hướng bàn phím (mũi tên, `PageUp`/`PageDown`, `Enter`, `Escape` trả focus) và đóng khi bấm ra ngoài.
