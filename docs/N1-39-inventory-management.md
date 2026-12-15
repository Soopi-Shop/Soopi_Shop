# N1-39 — Quản trị kho hàng (Inventory Management)

Tham chiếu: Schedule A25 · WBS 1.4.4.2 · BF-07 · FR-INV-01, FR-INV-02, FR-INV-03, FR-INV-04 · BR-INV-01, BR-INV-02, QM-QUAL-04.

## Phạm vi

- Phân hệ quản trị kho hàng dành cho **`STAFF`** và **`ADMIN`** (RBAC Matrix BF-07); chặn Guest (`401`), `CUSTOMER` (`403 AUTH_FORBIDDEN`) và tài khoản bị khóa (`403 AUTH_ACCOUNT_LOCKED`).
- Sử dụng trực tiếp các bảng `product_variants`, `products`, `categories`, `brands`, `inventory_transactions`, `users` từ schema Flyway hiện có (không cần migration mới).
- **Quy tắc bất biến Không Âm Kho (`BR-INV-01`, `QM-QUAL-04`):**
  - Mọi biến động tồn kho (`STOCK_IN`, `ADJUSTMENT`) đều khóa dòng sản phẩm cha và biến thể bằng `SELECT ... FOR UPDATE OF p, v` bên trong giao dịch ACID (`@Transactional`), đảm bảo tuần tự hóa các thao tác đồng thời trên nhiều SKU cùng sản phẩm và tránh lệch `products.status`.
  - Backend kiểm tra `stock_quantity + quantity_change >= 0` trước khi cập nhật, kết hợp ràng buộc cấp DB `CHECK (stock_quantity >= 0)` và `chk_inventory_math (quantity_before + quantity_change = quantity_after)`.
- **Quy tắc truy vết 100% (`BR-INV-02`, `FR-INV-04`):**
  - Tuyệt đối không cập nhật trực tiếp `product_variants.stock_quantity` mà không ghi đồng thời bản ghi tương ứng vào `inventory_transactions` (`variant_id`, `order_id`, `transaction_type`, `quantity_before`, `quantity_change`, `quantity_after`, `note`, `performed_by`, `created_at`).
- **Tự động mở bán lại khi nhập kho (`FR-INV-02`):**
  - Khi lập phiếu nhập kho (`STOCK_IN`) làm `stock_quantity > 0` và sản phẩm cha đang ở trạng thái `OUT_OF_STOCK`, hệ thống tự động chuyển `products.status` sang `ACTIVE` (giữ nguyên nếu sản phẩm đang `INACTIVE`).
- **Điều chỉnh kiểm kê (`FR-INV-03`):**
  - Cho phép điều chỉnh tăng/giảm (`quantityChange != 0`), bắt buộc nhập lý do (`reason` không rỗng) để kiểm soát thất thoát.
- **Giao diện Frontend (`/admin/inventory`):**
  - Truy cập bởi `STAFF` và `ADMIN` thông qua guard `RequireStaffOrAdmin` và liên kết **Kho hàng** trong `AdminLayout` (nhãn sidebar `Vận hành (Kho & Đơn)` phản ánh quyền vận hành Kho/Đơn của Staff theo BF-07/BF-08, trong khi Dashboard & Voucher vẫn giữ chế độ chỉ xem theo `N1-42`).
  - Gồm thẻ thống kê nhanh (Tổng SKU, Sắp hết hàng `<= ngưỡng`, Hết hàng `= 0`), tab **Tồn kho SKU** (tìm kiếm, lọc `ALL` / `LOW_STOCK` (`stock_quantity <= low_stock_threshold`, bao gồm cả `0` để không sót SKU cạn hàng) / `OUT_OF_STOCK` (`= 0`) / `IN_STOCK`, modal Nhập kho & Kiểm kê có xem trước tồn sau điều chỉnh) và tab **Nhật ký biến động kho**.

## API

| Method & Path | Quyền | Mô tả |
| --- | --- | --- |
| `GET /api/v1/inventory/skus` | `STAFF`, `ADMIN` | Danh sách tồn kho SKU (`query`, `stockFilter`, `activeOnly`, `page`, `size`) |
| `POST /api/v1/inventory/stock-in` | `STAFF`, `ADMIN` | Lập phiếu nhập kho (`variantId`, `quantity >= 1`, `note`) |
| `POST /api/v1/inventory/adjustments` | `STAFF`, `ADMIN` | Lập phiếu điều chỉnh kiểm kê (`variantId`, `quantityChange != 0`, `reason` bắt buộc) |
| `GET /api/v1/inventory/transactions` | `STAFF`, `ADMIN` | Nhật ký biến động kho (`variantId`, `query`, `transactionType`, `page`, `size`) |

## Kiểm thử tự động

- **Backend (`InventoryServiceTest`, `InventoryControllerTest`, `InventoryPostgresTest`):**
  - `InventoryServiceTest`: xác minh RBAC (`CUSTOMER` bị chặn `AUTH_FORBIDDEN`), `stockIn` cộng dồn và tự mở bán lại từ `OUT_OF_STOCK` -> `ACTIVE` (không đụng `INACTIVE`), `adjustStock` chặn `quantityChange == 0`, chặn thiếu lý do, chặn âm kho.
  - `InventoryControllerTest` (`@WebMvcTest` + `SecurityConfig`): kiểm tra Guest (`401`), `CUSTOMER` (`403`), `STAFF`/`ADMIN` (`200`/`201`), validation đầu vào (`400 VALIDATION_ERROR`).
  - `InventoryPostgresTest` (Testcontainers PostgreSQL 16 + Flyway): xác minh lọc `LOW_STOCK`/`OUT_OF_STOCK`, bất biến `pv.stock_quantity = SUM(it.quantity_change)`, và điều chỉnh đồng thời nhiều luồng không gây âm kho.
- **Frontend:**
  - `npm run build` (`tsc -b && vite build`).
