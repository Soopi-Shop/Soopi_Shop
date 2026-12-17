# N1-41 — Vòng đời đơn hàng và Quản lý đơn (Customer / Staff / Admin)

Tham chiếu: Schedule A27 · WBS 1.4.3.3, 1.4.4.3 · BF-05, BF-08 · FR-ORD-06, FR-ORD-07, FR-OMS-01 · BR-ORD-03, BR-OMS-01.

## Phạm vi

- **Màn hình "Đơn hàng của tôi" (`/orders` — Customer, `FR-ORD-06`, `FR-ORD-07`):**
  - Xem danh sách đơn hàng cá nhân, lọc theo 6 trạng thái (`PENDING`, `CONFIRMED`, `PROCESSING`, `SHIPPING`, `COMPLETED`, `CANCELLED`), phân trang.
  - Xem chi tiết đơn hàng gồm thông tin giao hàng, phương thức/trạng thái thanh toán, danh sách sản phẩm lưu **Snapshot giá** (`productName`, `variantName`, `sku`, `listPrice`, `unitPrice`, `quantity`, `lineSubtotal`), tổng tiền và **lịch sử mốc thời gian chuyển trạng thái** (`statusHistory`).
  - Tự hủy đơn hàng kèm lý do bắt buộc (`1..500` ký tự) **chỉ khi đơn đang ở `PENDING`**; từ `CONFIRMED` / `PROCESSING` / `SHIPPING` trở đi nút tự hủy bị khóa kèm hướng dẫn liên hệ nhân viên hỗ trợ (`Ngoại lệ 2a`).
  - Khi đơn đạt `COMPLETED`, hiển thị liên kết **Viết đánh giá** trực tiếp tới `/products/{productId}`.
- **Màn hình "Quản lý đơn hàng" (`/admin/orders` — Staff & Admin, `FR-OMS-01`, `BR-OMS-01`):**
  - Xem danh sách toàn bộ đơn hàng, tìm kiếm theo mã đơn / tên / SĐT người nhận (`ILIKE ... ESCAPE '\\'`), lọc theo 6 trạng thái, phân trang.
  - Điều phối trạng thái một chiều theo **Strict State Machine (`BR-OMS-01`)**:
    - `PENDING → CONFIRMED → PROCESSING → SHIPPING → COMPLETED`
    - Cho phép hủy (`→ CANCELLED`, bắt buộc lý do) từ các trạng thái chưa kết thúc.
    - `COMPLETED` và `CANCELLED` là trạng thái kết thúc (Terminal States); Backend chặn mọi yêu cầu chuyển ngược/nhảy bước/sửa đơn đã kết thúc với `409 ORDER_INVALID_TRANSITION`.
  - Khi đơn `COD` chuyển `SHIPPING → COMPLETED` với `payment_status = 'UNPAID'`, tự động xác nhận thu tiền COD (`payments.status = 'SUCCESS'`, `orders.payment_status = 'PAID'`).
- **Quy tắc hủy đơn nguyên tử (`BR-ORD-03`):**
  - Trong một `@Transactional` duy nhất: khóa dòng `products` và `product_variants` (`FOR UPDATE OF p, pv` theo `variantId ASC`), cộng hoàn trả chính xác tồn kho, ghi nhật ký `inventory_transactions` (`ORDER_CANCEL_RESTOCK`), tự mở bán lại sản phẩm (`OUT_OF_STOCK → ACTIVE`) nếu biến thể `is_active = TRUE`, hoàn lượt voucher (`used_count - 1`), chuyển các bản ghi `payments` đang `PENDING` sang `FAILED`, và đồng bộ `orders.payment_status` (**`PAID → REFUNDED`**, **`UNPAID → FAILED`**).

## API

| Method & Path | Quyền | Ghi chú |
| --- | --- | --- |
| `GET /api/v1/orders` | `CUSTOMER` | Danh sách đơn hàng cá nhân (`status`, `page`, `size`). |
| `GET /api/v1/orders/{orderId}` | `CUSTOMER` | Chi tiết đơn hàng cá nhân (chặn xem đơn người khác bằng `404 ORDER_NOT_FOUND`). |
| `POST /api/v1/orders/{orderId}/cancel` | `CUSTOMER` | Body `{ reason }`. Chỉ cho phép hủy khi `PENDING` (`409 ORDER_CANCELLATION_NOT_ALLOWED` nếu đã xác nhận). |
| `GET /api/v1/admin/orders` | `STAFF`, `ADMIN` | Danh sách toàn bộ đơn hàng (`status`, `query`, `page`, `size`). |
| `GET /api/v1/admin/orders/{orderId}` | `STAFF`, `ADMIN` | Chi tiết đơn hàng bất kỳ. |
| `PUT /api/v1/admin/orders/{orderId}/status` | `STAFF`, `ADMIN` | Body `{ status, note? }`. Chuyển trạng thái theo State Machine (giữ tương thích với `PUT /api/v1/orders/{orderId}/status`). |

## Kiểm thử tự động

- **Backend** (`$env:JAVA_HOME = 'C:\Program Files\Java\jdk-21.0.12.1'; .\mvnw.cmd clean test`):
  - `OrderServiceTest`: kiểm tra phân quyền, chặn tài khoản `LOCKED`, State Machine, terminal states, hoàn kho + mở bán lại + hoàn voucher + đồng bộ `PAID → REFUNDED` và `UNPAID → FAILED`.
  - `OrderControllerTest`: kiểm tra RBAC (`401`/`403`/`200`) giữa Guest, Customer, Staff và Admin.
  - `OrderPostgresTest` (Testcontainers PostgreSQL 16 + CI bắt buộc không skip): kiểm chứng toàn bộ vòng đời đơn, hoàn kho, mở bán lại sản phẩm `OUT_OF_STOCK → ACTIVE`, hoàn lượt voucher, đồng bộ `payment_status` và tìm kiếm/lọc đơn quản trị.
- **Frontend** (`npm run lint`, `npm test`, `npm run build`):
  - `frontend/tests/orders.test.mjs`: kiểm tra Customer tự hủy đơn `PENDING`, khóa hủy ở `CONFIRMED`, Staff/Admin chuyển trạng thái theo State Machine và khóa thao tác ở `COMPLETED`.
