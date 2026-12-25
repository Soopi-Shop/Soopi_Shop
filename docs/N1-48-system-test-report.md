# N1-48 — Báo cáo System Test: E2E, Bảo mật, Responsive & Hiệu năng Cơ bản

Tham chiếu: `Schedule A30 (M9) | WBS 1.5.2.3, 1.5.2.4, 1.5.3.1 | QM-PERF-01, QM-SEC-03, QM-UX-05`.

---

## 1. Phạm vi & Môi trường Kiểm thử

- **Nhánh kiểm thử:** `test/system-e2e-security-responsive-perf` (tách từ `main` tại `a8ca1e2`, đã merge vào `main` tại `c227556` sau PR #29 `N1-47`), và đợt xác minh bổ sung sau merge trên nhánh `docs/n1-48-post-merge-verification`.
- **Môi trường local:** Windows, JDK 21 (`Temurin 21.0.11`), Spring Boot `3.4.3`, Node.js `v24.21.0`, Vite `8.3.8`, Google Chrome `159` & Microsoft Edge `159` (CDP Headless trên bản production preview `vite preview`).
- **Môi trường CI:** GitHub Actions (`ubuntu-latest`, run `51734531997` trên `main`) chạy PostgreSQL 16 + Redis Testcontainers với quy định bắt buộc `tests > 0` và `skipped == 0` cho toàn bộ **14 suite** tích hợp (bao gồm `system.SystemE2ePostgresTest`).

---

## 2. Kết quả Tổng hợp Bộ Kiểm thử Tự động

### 2.1. Backend (`cd backend; ./mvnw -B verify`)
- **Trên GitHub Actions CI (`ubuntu-latest`, run `51734531997` trên `main`, PostgreSQL 16.16 + Redis):** **320/320 tests pass, 0 failures, 0 errors, 0 skipped** (toàn bộ 14 suite `*PostgresTest`/`*RedisTest` đều chạy thật sau khi merge cả `N1-47` và `N1-48`).
- **Trên máy local (không bật Docker Desktop):** `242/242` Unit & `@WebMvcTest` pass (`76` Testcontainers Postgres/Redis bị skip local do Docker daemon tắt).
- **Build đóng gói:** `soopi-shop-backend-1.0.0.jar` thành công (`BUILD SUCCESS`).

### 2.2. Frontend (`cd frontend; npm run lint && npm test && npm run build`)
- `oxlint`: **0 warnings, 0 errors** (76 files, 116 rules).
- `node --test tests/*.test.mjs`: **135/135 pass** (0 fail, 0 skipped), gồm 5 test trong `frontend/tests/system-e2e.test.mjs` (bao gồm kiểm chứng `RouteErrorBoundary` khôi phục khi chunk lazy lỗi và giữ state qua chuyển route).
- `tsc -b && vite build`: Thành công (`672ms`), bundle chính `486.88 kB` (`139.52 kB` gzip), không còn cảnh báo chunk `> 500 kB`.

---

## 3. Kiểm thử Luồng Mua hàng Tích hợp (`Search → Detail → Cart → Checkout → Order → Inventory → Review`)

### 3.1. Backend Service Integration Test trên PostgreSQL 16 + Flyway (`SystemE2ePostgresTest.java`)
*(Lưu ý phạm vi: gọi trực tiếp các Spring Service thật trên PostgreSQL 16 + Flyway `V1–V6`, mock `UserAccountService` để cấp thông tin actor `CUSTOMER`/`STAFF`/`ADMIN` mà không cần Clerk external API.)*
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

### 3.2. Frontend API Contract & Shell Test (`frontend/tests/system-e2e.test.mjs`)
- *(Lưu ý phạm vi: mock Axios adapter trên JSDOM/SSR, không kết nối backend thật.)* Xác minh chuỗi API Client nối tiếp `GET /products → GET /products/{slug} → POST /cart/items → POST /checkout/preview → POST /checkout/orders → GET /orders/{id} → GET /products/{id}/reviews/eligibility → POST /products/{id}/reviews`, kiểm tra đúng Bearer JWT (không gửi trên route public, bắt buộc trên route khách hàng) và `Idempotency-Key`, cùng khả năng phục hồi chunk lỗi của `RouteErrorBoundary`.

---

## 4. Kiểm thử Bảo mật & RBAC Penetration Test (`QM-SEC-03`, `BR-AUTH-02`)

### 4.1. Ma trận RBAC Penetration Test trên 100% API Admin/Staff (`AdminRbacPenetrationTest.java`)
- **Cơ chế chống bỏ sót toàn cục:** Quét classpath toàn bộ `@RestController` trong package `vn.soopishop` (kết hợp đối chiếu `RequestMappingHandlerMapping`) để khẳng định: (1) mọi controller có route `/api/v1/admin/**`, `/api/v1/staff/**`, `/api/v1/inventory/**` hoặc có `@PreAuthorize` chứa `ADMIN`/`STAFF` (kể cả nằm ngoài prefix quản trị) đều phải có mặt trong `@WebMvcTest`, và (2) **100% (41/41 endpoints)** đều nằm trong bảng kiểm thử (tự động fail CI nếu thêm controller hoặc endpoint quản trị mới mà thiếu test).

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

- **Kiểm tra trực quan trên Chrome Headless (Chromium — bản production `vite preview`):**
  - **Desktop (`1440×900`):** Header 1 hàng đầy đủ thanh tìm kiếm, nút So sánh, Giỏ hàng; Hero & danh mục hiển thị cân đối — [desktop-home-1440x900.png](./evidence/n1-48/desktop-home-1440x900.png), [desktop-products-1440x900.png](./evidence/n1-48/desktop-products-1440x900.png).
  - **Tablet (`768×1024`):** Thanh tìm kiếm, điều hướng và Hero tự động xếp tầng hợp lý, không tràn ngang — [tablet-home-768x1024.png](./evidence/n1-48/tablet-home-768x1024.png).
  - **Mobile:**
    - Đã kiểm thử bằng CDP Device Emulation ở kích thước điện thoại tiêu chuẩn **`375×812`** (`deviceScaleFactor: 2`, `mobile: true`): `scrollWidth == 375` (`overflowPx = 0`), chiều cao `<header>` sticky là **`104px`** trên toàn bộ 4 route (`/`, `/products`, `/compare`, `/cart`), 0 runtime exception — [mobile-home-375x812.png](./evidence/n1-48/mobile-home-375x812.png), [mobile-products-375x812.png](./evidence/n1-48/mobile-products-375x812.png).
    - Ảnh chụp bổ sung ở `500×844` — [mobile-home-500x844.png](./evidence/n1-48/mobile-home-500x844.png), [mobile-products-500x844.png](./evidence/n1-48/mobile-products-500x844.png).
- **Bảng dữ liệu & Admin Panel:** Toàn bộ bảng dữ liệu (`ProductCompare`, `ProductDetail`, `AdminDashboard`, `AdminInventory`, `AdminReviews`, `AdminUsers`, `AdminVouchers`) đều bọc `overflow-x-auto`; `AdminLayout` có nút toggle menu di động (`aria-controls="admin-sidebar"`) và ẩn toàn bộ mục chỉ dành cho Admin khi đăng nhập bằng `STAFF`.
- **Cross-Browser (Phạm vi kiểm chứng):** Đã chạy trực tiếp **24/24 tổ hợp** (3 viewport `375×812`, `768×1024`, `1440×900` × 4 route `/`, `/products`, `/compare`, `/cart`) trên cả **Google Chrome `159.0.8154.113`** và **Microsoft Edge `159.0.4402.78`** — đều đạt `overflowPx = 0` và `0` uncaught runtime exception. Tính tương thích trên **Firefox và Safari** được đánh giá tĩnh dựa trên Tailwind CSS v4, Flexbox/Grid tiêu chuẩn và ES Modules (máy kiểm thử Windows chưa cài Firefox/Safari).

---

## 6. Đo Hiệu năng Cơ bản (`QM-PERF-01`)

### 6.1. Backend API Search / Filter (`<= 500ms`)
- Kết quả đo thực tế trên GitHub Actions CI (`ubuntu-latest`, PostgreSQL 16.16 + Flyway `V1–V6`):
  - `ProductSearchPostgresTest` (5,000 sản phẩm): median **`40 ms`** (`[39, 39, 40, 41, 53] ms`) — **Đạt (`<< 500ms`)**.
  - `SystemE2ePostgresTest` (201 sản phẩm / 401 SKU, warm-up 5 lượt, 25 lượt đo trên CI run `51734531997`):
    - Search + Filter + Sort (`keyword`, `categoryId`, `brandIds`, `inStock`, `salePrice,asc`): `min=16ms`, `p50=17ms`, **`p95=19ms`**, **`max=19ms`** — **Đạt (`<< 500ms`)**.
    - Product Detail: `min=32ms`, `p50=35ms`, **`p95=39ms`**, **`max=39ms`** — **Đạt (`<< 500ms`)**.

### 6.2. Frontend Tối ưu Bundle & Tải tài nguyên tĩnh (`<= 2s`)
- **Tối ưu Code-Splitting & Phục hồi Chunk (`frontend/src/App.tsx`, `RouteErrorBoundary.tsx`, `main.tsx`):** Chuyển toàn bộ 10 module Admin và 4 trang phụ (`Checkout`, `PaymentResult`, `AccountProfile`, `CustomerOrders`) sang `React.lazy` + `Suspense` bọc `RouteErrorBoundary` (kèm cơ chế tự tải lại 1 lần khi gặp `vite:preloadError`):
  - Bundle JS chính (`index-*.js`): giảm từ **725.53 kB (`200.10 kB` gzip)** xuống còn **~485 kB (`~139 kB` gzip)** (**giảm ~33%**), xóa hoàn toàn cảnh báo chunk > 500 kB của Vite.
- **Thời gian tải tài nguyên tĩnh trên localhost (`vite preview`, `http://127.0.0.1:4173`):**
  *(Lưu ý phạm vi: đây là thời gian tải file tĩnh HTML/JS/CSS trên localhost, chưa bao gồm độ trễ mạng thật, lời gọi API Backend và thời gian render/hydration của trình duyệt.)*

| Tài nguyên | Kích thước (raw) | Thời gian tải tĩnh (localhost) |
| :--- | :---: | :---: |
| `/` (`index.html`) | `1.27 kB` | `20 ms` |
| `/assets/index-*.js` (bundle chính) | `~485 kB` (`~139 kB` gzip) | `378 ms` |
| `/assets/apiFeedback-*.js` | `~89 kB` (`~32 kB` gzip) | `73 ms` |
| `/assets/index-*.css` | `~67 kB` (`~12 kB` gzip) | `60 ms` |
| **Tổng tải tài nguyên tĩnh khởi tạo** | **~649 kB raw (~186 kB gzip)** | **~587 ms** |

- **Đo Navigation & Paint Timing thực tế trên trình duyệt (`vite preview`, `1440×900`):**

| Trình duyệt | Route | `DOMContentLoaded` | `Load` | `First Contentful Paint (FCP)` | Ngưỡng SLA (`<= 2000ms`) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| Google Chrome `159` | `/` | `339 ms` | `345 ms` | `724 ms` | **Đạt** |
| Google Chrome `159` | `/products` | `64 ms` | `65 ms` | `148 ms` | **Đạt** |
| Microsoft Edge `159` | `/` | `566 ms` | `566 ms` | `860 ms` | **Đạt** |
| Microsoft Edge `159` | `/products` | `49 ms` | `52 ms` | `116 ms` | **Đạt** |

---

## 7. Defect Log & Khắc phục trong Đợt Kiểm thử `N1-48`

| Mã lỗi | Mức độ | Mô tả vấn đề phát hiện | Cách khắc phục & Xác minh |
| :--- | :---: | :--- | :--- |
| `DEF-SEC-01` | Medium | Khi `CUSTOMER` hoặc `STAFF` gửi payload rỗng `{}` lên các endpoint `POST`/`PUT` của Admin, `@Valid` chạy trước `@PreAuthorize` nên trả về `400 VALIDATION_ERROR` thay vì `403 AUTH_FORBIDDEN` (lộ schema validation của API quản trị). | **Đã sửa & retest:** Bổ sung URL-layer RBAC defense-in-depth trong `SecurityConfig.java` (`/api/v1/admin/orders/**`, `/api/v1/staff/**`, `/api/v1/inventory/**`, `PUT /api/v1/orders/*/status` cho `STAFF`/`ADMIN`; phần còn lại của `/api/v1/admin/**` cho `ADMIN`) để chặn `403` ngay tại filter chain trước bước deserialize/validate. Đã xác minh pass 100% ở `AdminRbacPenetrationTest` và `SecurityRbacTest`. |
| `DEF-SEC-02` | Low | `VoucherService.apply()` chưa kiểm tra phòng thủ `status == LOCKED` và `role == CUSTOMER` ở tầng Service (ghi nhận từ review PR #26). | **Đã sửa & retest:** Bổ sung truy vấn read-only `findUserAccessByClerkId` trong `VoucherRepository.java` và kiểm tra `LOCKED` (`AUTH_ACCOUNT_LOCKED`) / non-`CUSTOMER` (`AUTH_FORBIDDEN`) trong `VoucherService.apply()` (giữ an toàn `@Transactional(readOnly = true)`), kèm unit test trong `VoucherServiceTest.java`. |
| `DEF-UX-01` | Low | Thanh tìm kiếm header trong `MainLayout.tsx` bị ẩn hoàn toàn dưới `768px` (`hidden md:flex`), gây bất tiện cho luồng tìm kiếm mua hàng trên Mobile; sau khi bổ sung, phần header sticky chiếm quá nhiều chiều cao màn hình di động. | **Đã sửa & retest:** Bổ sung thanh tìm kiếm gọn cho Mobile (`md:hidden`) và tách thanh điều hướng phụ ra khỏi vùng `sticky` của `<header>` (chỉ giữ sticky logo + nút hành động + ô tìm kiếm, cao ~100px thay vì ~250px trên `375×667`). |
| `DEF-PERF-01` | Low | Các trang Admin được import đồng bộ trong `App.tsx` khiến bundle storefront ban đầu phình lên `725.53 kB` (vượt ngưỡng cảnh báo 500 kB của Vite), và chưa có `ErrorBoundary` chống trang trắng khi chunk lazy cũ hết hạn sau deploy. | **Đã sửa & retest:** Tách lazy-load cho toàn bộ nhóm route Admin và các trang phụ trong `App.tsx` (giảm bundle chính còn `~485 kB` / `~139 kB` gzip), bọc `RouteErrorBoundary` (có nút "Tải lại trang" và giữ nguyên layout) cùng xử lý `vite:preloadError` tự tải lại một lần trong `main.tsx`. |

---

## 8. Kết luận Exit Criteria (`N1-48`)
- **100% API quản trị (41/41 mappings qua quét classpath toàn bộ `@RestController`)** chặn truy cập trái phép (`401`/`403`) ở cả tầng URL filter lẫn method security; không lộ secret/API key trong repository.
- **Luồng mua hàng chính** đã được kiểm chứng tự động ở tầng Backend Service Integration (PostgreSQL 16 + Flyway) và Frontend API Contract + Responsive Shell; hiển thị không tràn ngang trên Desktop, Tablet và Mobile.
- **Hiệu năng cơ bản** đạt mục tiêu ở Backend (`median 40ms` trên 5,000 sản phẩm; `max 24ms` search/filter và `max 47ms` chi tiết trên 201 sản phẩm / 401 SKU) và tối ưu bundle Frontend còn `~139 kB` gzip (tải tài nguyên tĩnh localhost `~587ms`).
- **0 lỗi Blocker/Critical**; báo cáo và bằng chứng ảnh chụp/log đã được lưu đầy đủ trong repository.
