# N1-48 — Báo cáo System Test: E2E, Bảo mật, Responsive & Hiệu năng Cơ bản

Tham chiếu: `Schedule A30 (M9) | WBS 1.5.2.3, 1.5.2.4, 1.5.3.1 | QM-PERF-01, QM-SEC-03, QM-UX-05`.

---

## 1. Phạm vi & Môi trường Kiểm thử

- **Nhánh kiểm thử:** `test/system-e2e-security-responsive-perf` (tách từ `main` tại `a8ca1e2`).
- **Môi trường local:** Windows, JDK 21 (`Temurin 21.0.11`), Spring Boot `3.4.3`, Node.js `v24.21.0`, Vite `8.3.8`, Chrome Headless (production preview `vite preview`).
- **Môi trường CI:** GitHub Actions (`ubuntu-latest`) chạy PostgreSQL 16 + Redis Testcontainers với quy định bắt buộc `tests > 0` và `skipped == 0` cho toàn bộ **14 suite** tích hợp (bao gồm `system.SystemE2ePostgresTest`).

---

## 2. Kết quả Tổng hợp Bộ Kiểm thử Tự động

### 2.1. Backend (`cd backend; ./mvnw -B verify`)
- **Tổng số test:** `316` (`241/241` Unit & `@WebMvcTest` pass local, **0 failures, 0 errors**; `75` Testcontainers Postgres/Redis bị skip local do Docker Desktop daemon tắt và được bắt buộc chạy `skipped == 0` trên GitHub Actions CI).
- **Build đóng gói:** `soopi-shop-backend-1.0.0.jar` thành công (`BUILD SUCCESS`).

### 2.2. Frontend (`cd frontend; npm run lint && npm test && npm run build`)
- `oxlint`: **0 warnings, 0 errors** (75 files, 116 rules).
- `node --test tests/*.test.mjs`: **133/133 pass** (0 fail, 0 skipped), gồm 3 test mới trong `frontend/tests/system-e2e.test.mjs`.
- `tsc -b && vite build`: Thành công trong **876ms**, không còn cảnh báo chunk `> 500 kB`.

---

## 3. Kiểm thử End-to-End Luồng Mua hàng (`Search → Detail → Cart → Checkout → Order → Inventory → Review`)

### 3.1. Backend E2E trên PostgreSQL 16 + Flyway (`SystemE2ePostgresTest.java`)
- **Kịch bản 1 — Luồng mua hàng thành công (`fullPurchaseLifecycleFromSearchToVerifiedReview`):**
  1. `ProductSearchService.search` tìm đúng sản phẩm đang `ACTIVE` & còn hàng; `getProductDetail` trả SKU và tồn kho `10`.
  2. `CartService.addItem` thêm `2` SKU, tính đúng `subtotalAmount = 19,000,000`.
  3. `VoucherService.apply("e2e10")` tính đúng `voucherDiscount = 1,000,000`, `finalTotal = 18,000,000`.
  4. `CheckoutService.preview` & `placeOrder` với `Idempotency-Key` tạo đơn `PENDING`; gọi lặp lại cùng `Idempotency-Key` trả đúng `orderId` cũ, không trừ kho 2 lần.
  5. `InventoryService.listSkus` xác nhận tồn kho giảm `10 → 8`; `listTransactions` ghi nhận đúng 1 bút toán `ORDER_DEDUCT (-2)`.
  6. `ReviewService.eligibility` & `createReview` bị chặn `403 REV_NOT_VERIFIED_PURCHASE` khi đơn chưa `COMPLETED`.
  7. `OrderService.transition` chạy đủ vòng đời `PENDING → CONFIRMED → PROCESSING → SHIPPING → COMPLETED`.
  8. `DashboardService.summary` xác nhận `totalRevenue == 18,000,000` (`BR-OMS-02`).
  9. `ReviewService.createReview` sau `COMPLETED` thành công (`isVerifiedPurchase = true`), `ProductSearchService.getProductDetail` cập nhật `reviewCount = 1`, `avgRating = 5.00`.
- **Kịch bản 2 — Luồng hủy đơn & hoàn kho (`cancelPendingOrderRestoresStockAndVoucherAndKeepsReviewBlocked`):**
  - Hủy đơn `PENDING` hoàn tồn kho `8 → 10` (ghi bút toán `ORDER_CANCEL_RESTOCK (+2)`), hoàn `vouchers.used_count` về `0`, `DashboardService.totalRevenue == 0`, và tiếp tục chặn Review `403 REV_NOT_VERIFIED_PURCHASE`.

### 3.2. Frontend E2E Contract (`frontend/tests/system-e2e.test.mjs`)
- Xác minh chuỗi API Client nối tiếp `GET /products → GET /products/{slug} → POST /cart/items → POST /checkout/preview → POST /checkout/orders → GET /orders/{id} → GET /products/{id}/reviews/eligibility → POST /products/{id}/reviews` truyền đúng Bearer JWT và `Idempotency-Key`.

---

## 4. Kiểm thử Bảo mật & RBAC Penetration Test (`QM-SEC-03`, `BR-AUTH-02`)

### 4.1. Ma trận RBAC Penetration Test trên 100% API Admin/Staff (`AdminRbacPenetrationTest.java`)
- **Cơ chế chống bỏ sót:** Quét động `RequestMappingHandlerMapping` của Spring MVC khẳng định **41/41 endpoints** quản trị thuộc 8 controller đều nằm trong bảng kiểm thử (tự động fail CI nếu thêm endpoint quản trị mới mà thiếu test).

| Controller | Số Endpoints | Guest / Forged / Expired | Customer (+ JWT giả claim `ADMIN`) | Locked Admin | Staff | Admin |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `AdminCatalogController` (`/api/v1/admin/{categories,brands,products,...}`) | 22 | `401` (100%) | `403 AUTH_FORBIDDEN` (100%) | `403 AUTH_ACCOUNT_LOCKED` | `403 AUTH_FORBIDDEN` | Pass |
| `AdminUserController` (`/api/v1/admin/users/**`) | 3 | `401` (100%) | `403 AUTH_FORBIDDEN` (100%) | `403 AUTH_ACCOUNT_LOCKED` | `403 AUTH_FORBIDDEN` | Pass |
| `AdminVoucherController` (`/api/v1/admin/vouchers/**`) | 5 | `401` (100%) | `403 AUTH_FORBIDDEN` (100%) | `403 AUTH_ACCOUNT_LOCKED` | `403 AUTH_FORBIDDEN` | Pass |
| `AdminReviewController` (`/api/v1/admin/reviews/**`) | 2 | `401` (100%) | `403 AUTH_FORBIDDEN` (100%) | `403 AUTH_ACCOUNT_LOCKED` | `403 AUTH_FORBIDDEN` | Pass |
| `AdminOrderController` (`/api/v1/admin/orders/**`) | 3 | `401` (100%) | `403 AUTH_FORBIDDEN` (100%) | `403 AUTH_ACCOUNT_LOCKED` | Pass | Pass |
| `OrderController` (`PUT /api/v1/orders/{orderId}/status`) | 1 | `401` (100%) | `403 AUTH_FORBIDDEN` (100%) | `403 AUTH_ACCOUNT_LOCKED` | Pass | Pass |
| `InventoryController` (`/api/v1/inventory/**`) | 4 | `401` (100%) | `403 AUTH_FORBIDDEN` (100%) | `403 AUTH_ACCOUNT_LOCKED` | Pass | Pass |
| `DashboardController` (`/api/v1/staff/dashboard/summary`) | 1 | `401` (100%) | `403 AUTH_FORBIDDEN` (100%) | `403 AUTH_ACCOUNT_LOCKED` | Pass | Pass |
| **Tổng cộng** | **41** *(tính theo method+pattern)* | **Chặn 100%** | **Chặn 100%** | **Chặn 100%** | **Đúng phân quyền** | **Pass 100%** |

*(Ghi chú: 22 endpoints thuộc `AdminCatalogController` + 3 `AdminUser` + 5 `AdminVoucher` + 2 `AdminReview` + 3 `AdminOrder` + 1 `OrderStatus` + 4 `Inventory` + 1 `Dashboard` = **41 mappings** được `RequestMappingHandlerMapping` xác nhận phủ 100%.)*

### 4.2. Clerk JWT, Webhook & Kiểm tra Secret Hygiene (`RepoSecretHygieneTest.java`)
- **Clerk JWT:** Role luôn nạp từ bảng `users.role` trong DB; JWT chứa claim giả mạo `role: "ADMIN"` của tài khoản `CUSTOMER` bị chặn `403 AUTH_FORBIDDEN`. Token giả mạo chữ ký trả `401 AUTH_UNAUTHORIZED`, token hết hạn trả `401 AUTH_TOKEN_EXPIRED`.
- **Svix Webhook & CORS:** Webhook Clerk sai chữ ký Svix bị chặn `401 WEBHOOK_INVALID_SIGNATURE`; origin lạ bị CORS từ chối (`403`, không có `Access-Control-Allow-Origin`).
- **Không lộ Secret / API key trong Repo:** Quét toàn bộ `backend/src/main`, `frontend/src`, `.github/workflows` bằng `RepoSecretHygieneTest` và `git grep` — **0 secret thật bị lộ**; `.gitignore` đã loại trừ `.env` và `.env.*`; `application.yml` chỉ dùng biến môi trường.

---

## 5. Kiểm thử Responsive & Cross-Browser (`QM-UX-05`)

- **Kiểm tra trực quan trên Chrome Headless (bản production `vite preview`):**
  - **Desktop (`1440×900`):** Header 1 hàng đầy đủ thanh tìm kiếm, nút So sánh, Giỏ hàng; Hero & danh mục hiển thị cân đối — [desktop-home-1440x900.png](./evidence/n1-48/desktop-home-1440x900.png), [desktop-products-1440x900.png](./evidence/n1-48/desktop-products-1440x900.png).
  - **Tablet (`768×1024`):** Thanh tìm kiếm, điều hướng và Hero tự động xếp tầng hợp lý, không tràn ngang — [tablet-home-768x1024.png](./evidence/n1-48/tablet-home-768x1024.png).
  - **Mobile (`500×844`, breakpoint `< 640px`):** Thanh tìm kiếm mobile mới bổ sung (`#mobile-header-product-search`) hiển thị rõ ngay dưới top bar, nút `So sánh` & `Giỏ hàng` gọn trên 1 hàng, điều hướng tự xuống dòng không vỡ layout — [mobile-home-500x844.png](./evidence/n1-48/mobile-home-500x844.png), [mobile-products-500x844.png](./evidence/n1-48/mobile-products-500x844.png).
- **Bảng dữ liệu & Admin Panel:** Toàn bộ bảng dữ liệu (`ProductCompare`, `ProductDetail`, `AdminDashboard`, `AdminInventory`, `AdminReviews`, `AdminUsers`, `AdminVouchers`) đều bọc `overflow-x-auto`; `AdminLayout` có nút toggle menu di động (`aria-controls="admin-sidebar"`) và ẩn toàn bộ mục chỉ dành cho Admin khi đăng nhập bằng `STAFF`.
- **Cross-Browser:** Sử dụng chuẩn Tailwind CSS v4, CSS Flexbox/Grid chuẩn, React 19 & Vite ES module tiêu chuẩn, không dùng API độc quyền trình duyệt (tương thích Chrome, Edge, Firefox, Safari hiện đại).

---

## 6. Đo Hiệu năng Cơ bản (`QM-PERF-01`)

### 6.1. Backend API Search / Filter (`<= 500ms`)
- Kết quả đo thực tế trên GitHub Actions CI (`ubuntu-latest`, PostgreSQL 16.16 + Flyway `V1–V6`):
  - `ProductSearchPostgresTest` (5,000 sản phẩm): median **`40 ms`** (`[39, 39, 40, 41, 53] ms`) — **Đạt (`<< 500ms`)**.
  - `SystemE2ePostgresTest` (201 sản phẩm / 401 SKU, warm-up 5 lượt + 15 lượt đo):
    - Search + Filter + Sort (`keyword`, `categoryId`, `brandIds`, `inStock`, `salePrice,asc`): `min=21ms`, `p50=21ms`, **`p95=24ms`**, `max=24ms` — **Đạt (`<< 500ms`)**.
    - Product Detail: `min=40ms`, `p50=41ms`, **`p95=47ms`**, `max=47ms` — **Đạt (`<< 500ms`)**.

### 6.2. Frontend Tải trang & Tối ưu Bundle (`<= 2s`)
- **Tối ưu Code-Splitting (`frontend/src/App.tsx`):** Chuyển toàn bộ 10 module Admin và 4 trang phụ (`Checkout`, `PaymentResult`, `AccountProfile`, `CustomerOrders`) sang `React.lazy` + `Suspense`:
  - Bundle JS chính (`index-*.js`): giảm từ **725.53 kB (`200.10 kB` gzip)** xuống còn **485.11 kB (`138.95 kB` gzip)** (**giảm 33%**), xóa hoàn toàn cảnh báo chunk > 500 kB của Vite.
- **Thời gian tải tài nguyên thực tế trên bản production (`vite preview`, `http://127.0.0.1:4173`):**

| Tài nguyên | Kích thước (raw) | Thời gian tải (warm) | Đánh giá SLA (`<= 2s`) |
| :--- | :---: | :---: | :---: |
| `/` (`index.html`) | `1.27 kB` | `20 ms` | Đạt |
| `/assets/index-*.js` (bundle chính) | `485.11 kB` (`138.95 kB` gzip) | `378 ms` | Đạt |
| `/assets/apiFeedback-*.js` | `88.70 kB` (`31.52 kB` gzip) | `73 ms` | Đạt |
| `/assets/index-*.css` | `66.77 kB` (`11.82 kB` gzip) | `60 ms` | Đạt |
| **Tổng thời gian tải trọn bộ tài nguyên khởi tạo** | **~649 kB raw (~186 kB gzip)** | **~587 ms** | **Đạt (`<< 2000ms`)** |

---

## 7. Defect Log & Khắc phục trong Đợt Kiểm thử `N1-48`

| Mã lỗi | Mức độ | Mô tả vấn đề phát hiện | Cách khắc phục & Xác minh |
| :--- | :---: | :--- | :--- |
| `DEF-SEC-01` | Medium | Khi `CUSTOMER` hoặc `STAFF` gửi payload rỗng `{}` lên các endpoint `POST`/`PUT` của Admin, `@Valid` chạy trước `@PreAuthorize` nên trả về `400 VALIDATION_ERROR` thay vì `403 AUTH_FORBIDDEN` (lộ schema validation của API quản trị). | **Đã sửa & retest:** Bổ sung URL-layer RBAC defense-in-depth trong `SecurityConfig.java` (`/api/v1/admin/orders/**`, `/api/v1/staff/**`, `/api/v1/inventory/**`, `PUT /api/v1/orders/*/status` cho `STAFF`/`ADMIN`; phần còn lại của `/api/v1/admin/**` cho `ADMIN`) để chặn `403` ngay tại filter chain trước bước deserialize/validate. Đã xác minh pass 100% ở `AdminRbacPenetrationTest` và `SecurityRbacTest`. |
| `DEF-SEC-02` | Low | `VoucherService.apply()` chưa kiểm tra phòng thủ `status == LOCKED` và `role == CUSTOMER` ở tầng Service (ghi nhận từ review PR #26). | **Đã sửa & retest:** Bổ sung truy vấn read-only `findUserAccessByClerkId` trong `VoucherRepository.java` và kiểm tra `LOCKED` (`AUTH_ACCOUNT_LOCKED`) / non-`CUSTOMER` (`AUTH_FORBIDDEN`) trong `VoucherService.apply()` (giữ an toàn `@Transactional(readOnly = true)`), kèm unit test trong `VoucherServiceTest.java`. |
| `DEF-UX-01` | Low | Thanh tìm kiếm header trong `MainLayout.tsx` bị ẩn hoàn toàn dưới `768px` (`hidden md:flex`), gây bất tiện cho luồng tìm kiếm mua hàng trên Mobile. | **Đã sửa & retest:** Bổ sung thanh tìm kiếm gọn riêng cho Mobile (`md:hidden`) ngay trong header `MainLayout.tsx`, xác minh qua `system-e2e.test.mjs` và ảnh chụp `mobile-home-500x844.png`. |
| `DEF-PERF-01` | Low | Các trang Admin được import đồng bộ trong `App.tsx` khiến bundle storefront ban đầu phình lên `725.53 kB` (vượt ngưỡng cảnh báo 500 kB của Vite). | **Đã sửa & retest:** Tách lazy-load cho toàn bộ nhóm route Admin và các trang phụ trong `App.tsx`, giảm bundle chính xuống `485.11 kB` (`138.95 kB` gzip). |

---

## 8. Kết luận Exit Criteria (`N1-48`)
- **100% API quản trị (41/41 mappings)** chặn truy cập trái phép (`401`/`403`) ở cả tầng URL filter lẫn method security; không lộ secret/API key trong repository.
- **Luồng mua hàng chính** (`Search → Detail → Cart → Voucher → Checkout → Inventory → Order → Dashboard → Review`) đã được kiểm chứng tự động xuyên suốt ở cả Backend & Frontend, hiển thị mượt trên Desktop, Tablet và Mobile.
- **Hiệu năng cơ bản** đạt mục tiêu (`<= 500ms` cho API search/filter trên PostgreSQL 16 và `~587ms << 2000ms` cho tải trang Frontend production).
- **0 lỗi Blocker/Critical**; báo cáo và bằng chứng ảnh chụp/log đã được lưu đầy đủ trong repository.
