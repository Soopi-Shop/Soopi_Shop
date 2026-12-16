# N1-44 — Test Plan và Bộ Test Cases Chi Tiết (Soopi Shop)

Tham chiếu: `EPIC 5 — Kiểm thử và đảm bảo chất lượng | WBS 1.5.1 | SOOPI-QUAL-03 | SOOPI-API-CON-01`.

---

## 1. Mục tiêu và Phạm vi Kiểm thử (Test Plan)

### 1.1. Mục tiêu chất lượng (Quality Metrics — `SOOPI-QUAL-03`)
- **Độ phủ yêu cầu (RTM):** 100% yêu cầu Must-have (`REQ-01..REQ-09`) đều có test case kiểm chứng tương ứng.
- **Bảo mật & RBAC (`QM-SEC-03`, `BR-AUTH-02`):** 100% API quản trị và API khách hàng kiểm tra xác thực Clerk JWT & phân quyền RBAC tại Backend; không lưu mật khẩu ở CSDL nội bộ; tài khoản `LOCKED` bị chặn ngay lập tức.
- **Toàn vẹn dữ liệu:** Không âm tồn kho (`stock_quantity >= 0`), tính giá/giảm giá/tổng tiền 100% ở Backend (`BR-CART-01`), lưu snapshot giá khi đặt hàng, chỉ người mua đơn `COMPLETED` mới được review (`BR-REV-01`), doanh thu Dashboard chỉ tính đơn `COMPLETED` (`BR-OMS-02`).
- **Hiệu năng (`QM-PERF-01`):** Tìm kiếm/lọc sản phẩm (dùng index `pg_trgm` & composite index) đáp ứng mục tiêu `<= 500ms`.
- **Tiêu chí thoát (Exit Criteria):** 0 lỗi Blocker/Critical; toàn bộ Backend (`./mvnw -B verify` với PostgreSQL 16 + Flyway) và Frontend (`npm run lint`, `npm test`, `npm run build`) pass 100%.

### 1.2. Chiến lược 3 tầng kiểm thử
1. **Unit Tests:** JUnit 5 + Mockito cho Service/Criteria (`*ServiceTest`, `*CriteriaTest`) và Node Test Runner cho helper/store Frontend.
2. **Web / RBAC / UI Integration Tests:** Spring `@WebMvcTest` + `MockMvc` kiểm tra đầy đủ ma trận 5 trạng thái (`Guest`, `Customer`, `Staff`, `Admin`, `Locked`); Frontend JSDOM + React Testing Library style (`frontend/tests/*.test.mjs`).
3. **Database ACID Integration Tests:** Testcontainers `postgres:16-alpine` + Flyway migration thật (`*PostgresTest`) kiểm tra constraint SQL, khóa dòng `FOR UPDATE`, transaction isolation và chống race condition.

### 1.3. Môi trường kiểm thử
- **Backend:** JDK 21, Spring Boot 3.4.3, PostgreSQL 16 (`postgres:16-alpine` qua Testcontainers), Flyway (`V1`–`V4`).
- **Frontend:** Node.js 20/22, Vite 8, React 19, TypeScript, `oxlint`, JSDOM.
- **CI/CD:** GitHub Actions (`.github/workflows/ci.yml`) chạy tự động trên mỗi PR vào `main`.

---

## 2. Bộ Test Cases Chi Tiết theo Phân hệ

### 2.1. Xác thực, Clerk Sync & Quản lý Tài khoản (`BF-01`, `N1-26`, `N1-29`)

| Mã TC | Mô tả kịch bản | Tiền điều kiện | Kết quả mong đợi | Automated Suite |
| :--- | :--- | :--- | :--- | :--- |
| `TC-AUTH-01` | Guest gọi API bảo vệ không có JWT | Không có `Authorization` header | `401 AUTH_UNAUTHORIZED`, có `traceId` | `SecurityRbacTest`, `AdminUserControllerTest` |
| `TC-AUTH-02` | Tài khoản `LOCKED` gọi API bảo vệ | User `status = LOCKED` trong DB | `403 AUTH_ACCOUNT_LOCKED` | `SecurityRbacTest`, `auth.test.mjs` |
| `TC-AUTH-03` | Webhook Clerk ký sai chữ ký Svix | Header Svix sai | `401 WEBHOOK_INVALID_SIGNATURE` | `ClerkWebhookControllerTest` |
| `TC-AUTH-04` | Đồng bộ `user.created` / `user.updated` / `user.deleted` idempotent | DB PostgreSQL 16 | Upsert an toàn; `user.deleted` khóa tài khoản, không xóa cứng | `UserAccountPostgresTest` |
| `TC-AUTH-05` | Admin tự khóa mình hoặc khóa Admin hoạt động cuối cùng | 1 Admin active duy nhất | Chặn `409 USER_SELF_LOCK_NOT_ALLOWED` / `USER_LAST_ADMIN_REQUIRED` | `AdminUserServiceTest`, `admin-users.test.mjs` |

### 2.2. Quản trị Catalog & Tìm kiếm / Chi tiết sản phẩm (`BF-02`, `BF-06`, `N1-30`, `N1-31`, `N1-32`)

| Mã TC | Mô tả kịch bản | Tiền điều kiện | Kết quả mong đợi | Automated Suite |
| :--- | :--- | :--- | :--- | :--- |
| `TC-CAT-01` | Non-Admin (`Guest`/`Customer`/`Staff`) gọi API `/api/v1/admin/catalog/**` | Token tương ứng | `401` (Guest) hoặc `403 AUTH_FORBIDDEN` | `AdminCatalogControllerTest` |
| `TC-CAT-02` | Admin CRUD Category, Brand, SpecAttribute, Product, Variant (SKU) | Role `ADMIN` | Tạo/cập nhật thành công; trùng SKU trả `409 CATALOG_DUPLICATE_SKU`; xóa thực thể đang dùng trả `409 CATALOG_IN_USE` | `CatalogServiceTest`, `CatalogPostgresTest`, `catalog.test.mjs` |
| `TC-CAT-03` | Tìm kiếm từ khóa + lọc danh mục/hãng/giá/tồn kho/spec + sắp xếp | Dữ liệu catalog đã seed | Trả đúng sản phẩm `ACTIVE`/`OUT_OF_STOCK`, loại bỏ `INACTIVE`, `meta` phân trang chính xác | `ProductSearchPostgresTest`, `ProductSearchCriteriaTest`, `product-search.test.mjs` |
| `TC-CAT-04` | Xem chi tiết sản phẩm theo `id` hoặc `slug` và danh sách review công khai | Sản phẩm `ACTIVE` | Hiển thị gallery ảnh, biến thể SKU, giá niêm yết/sale, tồn kho, bảng thông số, chỉ review `is_visible = TRUE` | `ProductSearchControllerTest`, `product-detail.test.mjs` |
| `TC-CAT-05` | Truy cập sản phẩm `INACTIVE` hoặc slug không tồn tại | Sản phẩm ẩn / không tồn tại | `404 CATALOG_NOT_FOUND` | `ProductSearchPostgresTest` |

### 2.3. Giỏ hàng & Voucher (`BF-03`, `N1-34`, `N1-35`)

| Mã TC | Mô tả kịch bản | Tiền điều kiện | Kết quả mong đợi | Automated Suite |
| :--- | :--- | :--- | :--- | :--- |
| `TC-CART-01` | Guest thêm vào giỏ, sửa số lượng, quote giá từ Backend | Chưa đăng nhập | Lưu `localStorage`, đồng bộ đa tab, quote đối chiếu giá & tồn kho thực tế từ Backend | `cart.test.mjs`, `CartControllerTest` |
| `TC-CART-02` | Customer thêm/cập nhật vượt quá tồn kho hiện có | `quantity > stock_quantity` | `409 CART_EXCEEDS_STOCK` kèm `error.metadata.availableStock` và `currentInCart` | `CartServiceTest`, `CartPostgresTest` |
| `TC-CART-03` | Đồng bộ giỏ tạm Guest khi đăng nhập Customer (`POST /api/v1/cart/sync`) | Có sản phẩm trong giỏ tạm | Cộng gộp vào giỏ DB idempotent theo `syncId`, tự cắt về tồn kho tối đa và trả cảnh báo | `CartPostgresTest`, `cart.test.mjs` |
| `TC-CART-04` | Thêm biến thể từ trang Chi tiết sản phẩm (`ProductDetail`) | Chọn SKU còn hàng | Gọi `addItem` đúng `variantId` đã chọn và hiển thị phản hồi | `product-detail.test.mjs` |
| `TC-VCH-01` | Áp dụng voucher hợp lệ trên giỏ hàng (`POST /api/v1/cart/apply-voucher`) | Customer có hàng trong giỏ | Tính đúng `voucherDiscount`, `shippingFee`, `finalTotal` tại Backend; hiển thị trên trang Giỏ hàng | `VoucherPostgresTest`, `vouchers.test.mjs`, `cart.test.mjs` |
| `TC-VCH-02` | Áp dụng voucher hết hạn / hết lượt / chưa đủ giá trị tối thiểu / sai danh mục | Các điều kiện biên | Trả đúng mã lỗi `422` (`VOUCHER_EXPIRED`, `VOUCHER_USAGE_LIMIT_EXCEEDED`, `VOUCHER_MIN_ORDER_NOT_MET`, `VOUCHER_CATEGORY_MISMATCH`) | `VoucherServiceTest`, `VoucherPostgresTest` |

### 2.4. Đơn hàng & Vòng đời OMS (`BF-04`, `BF-05`, `N1-38`, `N1-41`)

| Mã TC | Mô tả kịch bản | Tiền điều kiện | Kết quả mong đợi | Automated Suite |
| :--- | :--- | :--- | :--- | :--- |
| `TC-ORD-01` | Customer xem danh sách và chi tiết đơn của chính mình | Đơn thuộc user | Trả đúng đơn của user; truy cập đơn người khác trả `404 ORDER_NOT_FOUND` | `OrderControllerTest`, `OrderPostgresTest` |
| `TC-ORD-02` | Customer hủy đơn ở trạng thái `PENDING` kèm lý do | Đơn `PENDING` | Chuyển `CANCELLED`, hoàn tồn kho (`stock_quantity` + `inventory_transactions`) và hoàn lượt voucher | `OrderPostgresTest` |
| `TC-ORD-03` | Customer hủy đơn đã `CONFIRMED`/`SHIPPING` | Đơn không còn `PENDING` | Chặn `409 ORDER_CANCELLATION_NOT_ALLOWED` | `OrderServiceTest`, `OrderPostgresTest` |
| `TC-ORD-04` | Staff/Admin chuyển trạng thái hợp lệ & sai vòng đời | Role `STAFF`/`ADMIN` | Hợp lệ cập nhật `order_status_history`; nhảy cóc sai quy trình trả `409 ORDER_INVALID_TRANSITION` | `OrderServiceTest`, `OrderPostgresTest` |

### 2.5. Đánh giá Sản phẩm & Kiểm duyệt (`BF-05`, `BF-08`, `N1-37`)

| Mã TC | Mô tả kịch bản | Tiền điều kiện | Kết quả mong đợi | Automated Suite |
| :--- | :--- | :--- | :--- | :--- |
| `TC-REV-01` | Customer gửi review cho sản phẩm đã mua ở đơn `COMPLETED` | Đơn `COMPLETED` chứa SP | `201 Created`, `isVerifiedPurchase = true`, `products.avg_rating` & `review_count` cập nhật chính xác | `ReviewPostgresTest`, `ReviewControllerTest`, `review.test.mjs` |
| `TC-REV-02` | Customer gửi review khi chưa mua / đơn `PENDING` / đơn người khác | Không thỏa `BR-REV-01` | Chặn `403 REV_NOT_VERIFIED_PURCHASE` | `ReviewPostgresTest`, `ReviewServiceTest` |
| `TC-REV-03` | Customer gửi trùng review trên cùng `(user, product, order)` | Đã review đơn đó | Chặn `409 REV_ALREADY_REVIEWED` | `ReviewPostgresTest`, `ReviewServiceTest` |
| `TC-REV-04` | Admin ẩn/hiện review vi phạm (`PATCH /api/v1/admin/reviews/{id}/visibility`) | Role `ADMIN` (`STAFF` bị `403`) | Review ẩn biến mất khỏi API công khai; `avg_rating` và `review_count` tính lại chỉ trên `is_visible = TRUE` | `ReviewPostgresTest`, `ReviewControllerTest`, `review.test.mjs` |

### 2.6. Dashboard Doanh thu & Đơn hàng (`BF-08`, `N1-42`)

| Mã TC | Mô tả kịch bản | Tiền điều kiện | Kết quả mong đợi | Automated Suite |
| :--- | :--- | :--- | :--- | :--- |
| `TC-DASH-01` | Doanh thu chỉ tính trên đơn `COMPLETED` (`BR-OMS-02`) | Có đơn đủ 6 trạng thái | `totalRevenue` chỉ cộng `final_total` của đơn `COMPLETED`; đơn `CANCELLED`/`PENDING` không cộng | `DashboardPostgresTest` |
| `TC-DASH-02` | Staff truy cập Dashboard chế độ Read-only | Role `STAFF` | `readOnly = true`, ẩn menu quản trị và nút chỉnh sửa sản phẩm; `Customer`/`Guest` bị chặn `403`/`401` | `DashboardControllerTest`, `admin-dashboard.test.mjs` |

---

## 3. Ma trận Trạng thái Thực thi (Cập nhật đến `main`)

- **Đã phủ kiểm thử tự động đầy đủ:** `BF-01` (Auth/Users), `BF-02` & `BF-06` (Catalog/Search/Detail), `BF-03` (Cart & Voucher), `BF-05` (Order History/Cancel & Reviews), `BF-08` (Dashboard & Review Moderation).
- **Chờ hoàn thiện từ các PR đang mở để chạy Integration Test (`N1-47`):** `N1-33` (Compare — PR #15), `N1-36` (Customer Profile/Address — To Do), `N1-38` (Checkout — PR #18), `N1-39` (Inventory — PR #16), `N1-40` (Payment Sandbox — In Progress).
