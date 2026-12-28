# 🛒 Soopi Shop — Backend API

Quản trị catalog: [API và hướng dẫn nghiệm thu N1-30](../docs/N1-30-admin-catalog-management.md).

Quản trị tài khoản: xem [API và hướng dẫn nghiệm thu N1-29](../docs/N1-29-admin-account-management.md).

> **UIT – Học phần Quản lý Dự án | Nhóm 16**
>
> Nền tảng thương mại điện tử kinh doanh **linh kiện máy tính**, được xây dựng trên Spring Boot 3 với PostgreSQL, Redis và xác thực Clerk JWT.

---

## 📋 Tổng quan ứng dụng

Soopi Shop Backend là REST API server cung cấp toàn bộ nghiệp vụ cho cửa hàng linh kiện máy tính trực tuyến.

### Tech Stack

| Thành phần | Công nghệ |
| :--- | :--- |
| **Runtime** | Java 21 (LTS) |
| **Framework** | Spring Boot `3.4.3` |
| **Database** | PostgreSQL `16` (Local Docker / **Neon Serverless Free-tier**) |
| **Cache** | Redis `7` |
| **Migration** | Flyway (V1–V3) |
| **Authentication** | Clerk OAuth2 / JWT (JWKS) |
| **Authorization** | RBAC nội bộ: `CUSTOMER`, `STAFF`, `ADMIN` |
| **API Docs** | SpringDoc OpenAPI 3 / Swagger UI |
| **Build Tool** | Maven Wrapper (`mvnw`) |
| **Container** | Docker & Docker Compose |

### Các module chính

```
vn.soopishop
├── config/
│   ├── DotenvEnvironmentPostProcessor   # Nạp DATABASE_URL / FLYWAY_DATABASE_URL (Local & Neon SSL)
│   └── SecurityConfig                   # Spring Security + OAuth2 Resource Server
├── seed/
│   ├── CatalogSeedData                  # Dữ liệu mẫu 9 nhóm linh kiện (90 sản phẩm, 124 SKU)
│   └── DatabaseSeeder                   # Seed dữ liệu mẫu (idempotent theo từng SKU/đơn hàng)
└── verify/
    └── DatabaseVerifier                 # Kiểm chứng 6 nhóm quy tắc toàn vẹn & Catalog/Search
```

### Kiến trúc Database (18 bảng / 6 phân hệ)

| Phân hệ | Bảng |
| :--- | :--- |
| 👤 Người dùng & RBAC | `users`, `user_addresses` |
| 🗂️ Danh mục & Sản phẩm | `categories`, `brands`, `products`, `product_variants`, `product_images`, `product_specifications`, `category_spec_attributes` |
| 🛒 Giỏ hàng & Voucher | `carts`, `cart_items`, `vouchers` |
| 📦 Đơn hàng & Thanh toán | `orders`, `order_items`, `order_status_history`, `payments` |
| 📊 Tồn kho | `inventory_transactions` |
| ⭐ Đánh giá | `reviews` |

| Flyway Migration | Nội dung |
| :--- | :--- |
| [`V1__initial_schema.sql`](src/main/resources/db/migration/V1__initial_schema.sql) | Khởi tạo 18 bảng lõi |
| [`V2__integrity_hardening.sql`](src/main/resources/db/migration/V2__integrity_hardening.sql) | Gia cố toàn vẹn, bổ sung partial index & GIN index `pg_trgm` cho tìm kiếm `≤ 500ms` |
| [`V3__clerk_user_deletions.sql`](src/main/resources/db/migration/V3__clerk_user_deletions.sql) | Bổ sung bảng dấu xóa Clerk để chặn mở khóa/tái tạo danh tính đã xóa; ngoài 18 bảng nghiệp vụ hiện có |

---

## ⚙️ Yêu cầu môi trường

| Công cụ | Phiên bản tối thiểu |
| :--- | :--- |
| **JDK** | 21 |
| **Docker** | 24+ |
| **Docker Compose** | v2 (plugin) |
| **Maven** | Tích hợp sẵn qua `mvnw` — không cần cài thêm |

---

## 🚀 Hướng dẫn chạy chương trình

### Bước 1 — Tạo file `.env`

```bash
# macOS / Linux
cp .env.example .env

# Windows (PowerShell)
Copy-Item .env.example .env
```

Chỉnh thông số trong `.env` nếu cần. **Không commit file `.env` lên Git.**

<details>
<summary>Xem nội dung mặc định <code>.env.example</code></summary>

```env
# ==== Backend ====
SERVER_PORT=8000

# ==== PostgreSQL ====
POSTGRES_HOST=postgres
POSTGRES_DB=soopi_shop
POSTGRES_PORT=5432
POSTGRES_USER=soopi_user
POSTGRES_PASSWORD=soopi_dev_password_change_me
DATABASE_URL=postgresql://soopi_user:soopi_dev_password_change_me@postgres:5432/soopi_shop

# ==== Redis ====
REDIS_HOST=redis
REDIS_PORT=6379
REDIS_PASSWORD=

# ==== Clerk OAuth2 ====
CLERK_ISSUER_URI=
CLERK_SECRET_KEY=
CLERK_WEBHOOK_SECRET=
```

</details>

---

### Bước 2 — Khởi chạy bằng Docker Compose

#### 🔧 Môi trường Development (khuyên dùng khi phát triển)

Bao gồm **Spring Boot** (port `8000`, debug port `5005`), **PostgreSQL 16** (port `5433`) và **Redis 7** (port `6379`).  
Source code được mount vào container — **Spring Boot DevTools** tự reload khi code thay đổi (~1–2s).

```bash
docker compose -f docker-compose.dev.yml up -d
```

Xem log backend:
```bash
docker compose -f docker-compose.dev.yml logs -f backend
```

Dừng và xóa container:
```bash
# Chỉ dừng
docker compose -f docker-compose.dev.yml down

# Dừng và xóa toàn bộ volume (reset DB)
docker compose -f docker-compose.dev.yml down -v
```

#### 🏭 Môi trường Production (multi-stage build)

```bash
docker compose up -d --build
```

> Build multi-stage với JRE 21 Alpine runtime — image nhỏ gọn, tối ưu bảo mật. Healthcheck tích hợp sẵn.

#### ☁️ Kết nối Cloud Database Free-tier — Neon Serverless PostgreSQL 16

Dự án chọn **Neon** làm dịch vụ Managed PostgreSQL Free-tier (0 VNĐ, không cần thẻ tín dụng, 0.5 GB storage, 100 CU-hours/tháng, chạy **PostgreSQL 16** thuần, hỗ trợ sẵn extension **`pg_trgm`** cho `V2__integrity_hardening.sql` và **Database Branching**).

1. Tạo project PostgreSQL 16 trên [Neon Console](https://console.neon.tech/) (khuyên chọn region `ap-southeast-1` Singapore cho độ trễ thấp tại Việt Nam).
2. Lấy chuỗi kết nối trong **Connection Details** và dán vào `backend/.env`:
   ```env
   # Pooled endpoint cho ứng dụng runtime (HikariCP)
   DATABASE_URL=postgresql://<user>:<password>@<endpoint>-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require

   # Direct endpoint (không có '-pooler') khuyến nghị cho Flyway Migration để tránh xung đột advisory lock trên PgBouncer
   FLYWAY_DATABASE_URL=postgresql://<user>:<password>@<endpoint>.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require

   # Tối ưu Neon scale-to-zero Free-tier (không giữ kết nối nhàn rỗi)
   DB_POOL_MIN_IDLE=0
   ```
   > [!TIP]
   > `DotenvEnvironmentPostProcessor` tự động giữ tham số SSL và chuẩn hóa `channel_binding=require` (libpq) sang `channelBinding=require` (pgJDBC), nên bạn có thể dán nguyên chuỗi từ Neon Console mà không cần tự chuyển đổi sang `jdbc:postgresql://`.
3. Chạy Flyway Migration + Seed + Kiểm chứng trực tiếp lên Neon từ máy host (không cần container PostgreSQL local):
   ```powershell
   # Windows (PowerShell)
   .\mvnw.cmd spring-boot:run "-Dspring-boot.run.arguments=--spring.main.web-application-type=none --seed --verify"
   ```
   ```bash
   # macOS / Linux
   ./mvnw spring-boot:run -Dspring-boot.run.arguments="--spring.main.web-application-type=none --seed --verify"
   ```

---

### Bước 3 — Seed dữ liệu mẫu & Kiểm chứng

Chạy sau khi container backend đã khởi động thành công (`docker compose -f docker-compose.dev.yml up -d`) — hoặc chạy trực tiếp bằng `mvnw` khi trỏ sang Neon Cloud DB như hướng dẫn ở trên.

Thực thi lệnh Maven trực tiếp bên trong container `soopi_shop_backend` (không cần cài Java trên máy host):

**Windows (PowerShell):**
```powershell
docker exec soopi_shop_backend mvn spring-boot:run "-Dspring-boot.run.jvmArguments=" "-Dspring-boot.run.arguments=--spring.main.web-application-type=none --seed --verify"
```

**macOS / Linux:**
```bash
docker exec soopi_shop_backend mvn spring-boot:run -Dspring-boot.run.jvmArguments="" -Dspring-boot.run.arguments="--spring.main.web-application-type=none --seed --verify"
```

> [!NOTE]
> Tham số `-Dspring-boot.run.jvmArguments=""` và `--spring.main.web-application-type=none` giúp tiến trình CLI chạy mà không khởi động web server (không mở cổng HTTP), tránh xung đột cổng debug `5005` hay port `8000` với ứng dụng chính đang chạy trong container.

Hoặc sử dụng `docker compose run` với container tạm:

**Windows (PowerShell):**
```powershell
docker compose -f docker-compose.dev.yml run --rm --no-deps --entrypoint mvn backend spring-boot:run "-Dspring-boot.run.jvmArguments=" "-Dspring-boot.run.arguments=--spring.main.web-application-type=none --seed --verify"
```

**macOS / Linux:**
```bash
docker compose -f docker-compose.dev.yml run --rm --no-deps --entrypoint mvn backend spring-boot:run -Dspring-boot.run.jvmArguments="" -Dspring-boot.run.arguments="--spring.main.web-application-type=none --seed --verify"
```


| Tham số | Chức năng |
| :--- | :--- |
| `--seed` | Chèn dữ liệu mẫu **9 danh mục** (CPU, GPU, Mainboard, RAM, SSD/HDD, PSU, Case, Tản nhiệt, Phụ kiện) với **90 sản phẩm, 120+ biến thể SKU, 48 thuộc tính thông số** (idempotent — chạy nhiều lần không bị trùng) |
| `--verify` | Kiểm chứng **6 nhóm quy tắc** của CSDL & dữ liệu Catalog/Search |

<details>
<summary>Kết quả kiểm chứng mong đợi</summary>

| # | Kiểm chứng | Kết quả |
| --- | :--- | :---: |
| 1 | Đếm đủ 18 bảng với dữ liệu mẫu (9 danh mục, 22 thương hiệu, 48 thuộc tính spec, 90 sản phẩm, 120+ biến thể) | `PASS` |
| 2 | **BR-INV-01** — Chống tồn kho âm (`CHECK stock_quantity >= 0`) | `PASS` |
| 3 | **QM-SEC-03** — Không tồn tại `users.password_hash`, 100% user có `clerk_user_id` dạng `user_*` | `PASS` |
| 4 | **BR-INV-02** — `product_variants.stock_quantity == SUM(inventory_transactions.quantity_change)` | `PASS` |
| 5 | **V2 Hardening** — FK `reviews` là `ON DELETE RESTRICT`, đủ 3 index mới (`idx_orders_user_voucher_active`, `pg_trgm`) | `PASS` |
| 6 | **Catalog & Search Readiness** — Đủ 9 nhóm linh kiện, ≥ 10 SP & ≥ 4 spec lọc mỗi nhóm, đủ ảnh đại diện & không lệch danh mục spec | `PASS` |

</details>

---

## 🌐 Các đường dẫn (Endpoints)

Sau khi ứng dụng khởi động, truy cập các URL sau:

| Mục đích | URL |
| :--- | :--- |
| 🏠 **API Base** | `http://localhost:8000` |
| 📄 **Swagger UI** | `http://localhost:8000/swagger-ui/index.html` |
| 📐 **OpenAPI JSON** | `http://localhost:8000/v3/api-docs` |
| ❤️ **Health Check** | `http://localhost:8000/actuator/health` |
| ℹ️ **App Info** | `http://localhost:8000/actuator/info` |

> [!NOTE]
> Thay `8000` bằng giá trị `SERVER_PORT` trong file `.env` nếu bạn đã chỉnh lại cổng.

> [!IMPORTANT]
> Xác thực Clerk JWT + RBAC **luôn bật** (BR-AUTH-02). Không cần token: `GET /api/v1/categories|brands|products/**`, `POST /api/v1/webhooks/clerk` (kiểm tra chữ ký Svix), `GET /api/v1/payments/vnpay/return` và `/ipn` (kiểm tra chữ ký VNPay), Swagger và `/actuator/health`.
> API được bảo vệ bằng Clerk JWT; quyền truy cập theo vai trò được khai báo tại từng controller method bằng `@PreAuthorize`, không dựa trên tiền tố URL `/admin` hoặc `/staff`. Tài khoản `LOCKED` bị trả `403 AUTH_ACCOUNT_LOCKED`.
> Thiếu `CLERK_ISSUER_URI` thì app vẫn chạy (seed/verify, API public) nhưng mọi API cần đăng nhập trả `401`.
>
> **Đồng bộ user:** Webhook `user.created/updated/deleted` ghi vào bảng `users` (`user.deleted` → khóa `LOCKED`, không xóa cứng).
> Nếu user gọi API trước khi webhook kịp tới, backend tự lấy thông tin từ Clerk Backend API bằng `CLERK_SECRET_KEY` (JIT); nếu không lấy được → `503 AUTH_USER_NOT_SYNCED` (`metadata.retryAfterMs = 1000`) để FE retry.
> Gán quyền `STAFF`/`ADMIN` làm trong DB (sau này qua API Admin – N1-29), không lấy role từ Clerk.

### Payment Sandbox (FR-ORD-05)

| Method & endpoint | Quyền | Chức năng |
|---|---|---|
| `POST /api/v1/orders/{orderId}/payments` | Customer sở hữu đơn | Tạo payment attempt cho order `PENDING`; request chọn `VNPAY_SANDBOX`, `MOCK_GATEWAY` hoặc `COD`. Response có `paymentId`, `transactionRef`, `provider`, `status`, và `redirectUrl` cho VNPay. |
| `GET /api/v1/payments/vnpay/return` | Public, có xác minh chữ ký | Nhận browser return và redirect về `PAYMENT_FRONTEND_RESULT_URL` kèm `orderId`, `paymentStatus`, `gatewayResponseCode`. Chỉ dùng để hiển thị; không tự chốt payment thành công. |
| `GET /api/v1/payments/vnpay/ipn` | Public, xác minh HMAC-SHA512 | Nhận IPN, đối chiếu mã merchant, transaction ref, amount; cập nhật `payments` và `orders.payment_status` idempotent, trả `RspCode`/`Message` cho VNPay. |
| `POST /api/v1/payments/{paymentId}/mock-result` | Customer sở hữu đơn; chỉ profile dev/test/UAT | Mô phỏng kết quả `SUCCESS` hoặc `FAILED`; route không được đăng ký ngoài các profile này. |

Ví dụ tạo thanh toán VNPay:

```json
{"provider":"VNPAY_SANDBOX"}
```

Khi `VNPAY_ENABLED=false`, backend chọn Mock fallback nếu Mock được bật trong profile dev/test/UAT; khách cũng có thể tạo attempt mới bằng Mock hoặc COD sau attempt lỗi. Payment attempt đang `PENDING` không bị thay thế bởi attempt khác. COD giữ `UNPAID` đến khi Staff/Admin chuyển order từ `SHIPPING` sang `COMPLETED`; lúc đó payment COD được ghi `SUCCESS` và order thành `PAID`. Hủy order đánh dấu các payment attempt đang chờ là `FAILED`.

Đặt các biến VNPay trong `backend/.env` và cấu hình các Return/IPN URL tương ứng trong merchant portal. IPN URL phải truy cập được từ VNPay; không commit TmnCode/HashSecret vào Git:

| Biến | Mục đích |
|---|---|
| `VNPAY_ENABLED` | Bật VNPay; `false` dùng Mock fallback nếu profile cho phép |
| `VNPAY_PAYMENT_URL` | Payment URL Sandbox (mặc định trỏ tới VNPay Sandbox) |
| `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` | Thông tin merchant và khóa ký/kiểm chữ ký |
| `VNPAY_RETURN_URL`, `VNPAY_IPN_URL` | Browser return và server-to-server IPN đã đăng ký |
| `VNPAY_EXPIRE_MINUTES` | Thời gian hiệu lực URL thanh toán, mặc định 15 phút |
| `PAYMENT_FRONTEND_RESULT_URL` | Trang frontend nhận redirect sau browser return |
| `MOCK_PAYMENT_ENABLED` | Bật/tắt Mock trong profile dev; profile prod không đăng ký Mock result route |

Không thêm migration cho FR-ORD-05 hiện tại: schema `payments`/`orders` đã lưu provider, transaction ref, amount, status, callback payload và thời điểm thanh toán.

---

## 👥 Tài khoản mẫu (Local Dev / UAT)

> [!CAUTION]
> Các `clerk_user_id` dạng `user_seed_*` chỉ dùng cho môi trường **phát triển cục bộ / UAT**.  
> **Tuyệt đối không sử dụng trên Production.** PostgreSQL không lưu mật khẩu — xác thực do Clerk quản lý.

| Clerk User ID | Email | Role | Trạng thái |
| :--- | :--- | :---: | :---: |
| `user_seed_admin_01` | `admin@soopishop.vn` | `ADMIN` | ✅ ACTIVE |
| `user_seed_staff_01` | `staff@soopishop.vn` | `STAFF` | ✅ ACTIVE |
| `user_seed_khach1_01` | `khach1@gmail.com` | `CUSTOMER` | ✅ ACTIVE |
| `user_seed_khach2_01` | `khach2@gmail.com` | `CUSTOMER` | ✅ ACTIVE |
| `user_seed_khach3_01` | `khach3@gmail.com` | `CUSTOMER` | ✅ ACTIVE |
| `user_seed_locked_01` | `locked@gmail.com` | `CUSTOMER` | 🔒 LOCKED |

---

## 🔧 Cấu hình nâng cao

### Hot Reload (Dev)

Spring Boot DevTools tự động reload khi bạn compile trong IDE:
- **IntelliJ IDEA:** `Ctrl + F9` (Build Project)
- **Eclipse:** `Ctrl + B`

### Remote Debug

Port `5005` được expose trong môi trường dev. Kết nối từ IDE:
```
Host: localhost
Port: 5005
Debugger mode: Attach to remote JVM
```

### Biến môi trường quan trọng

| Biến | Mô tả | Mặc định |
| :--- | :--- | :--- |
| `SERVER_PORT` | Cổng HTTP của Spring Boot | `8000` |
| `DATABASE_URL` | Chuỗi kết nối PostgreSQL (Docker local hoặc Neon Cloud SSL) | _(xem `.env.example`)_ |
| `FLYWAY_DATABASE_URL` | Direct endpoint riêng cho Flyway Migration khi dùng Neon Pooled endpoint | _(tùy chọn)_ |
| `DB_POOL_MIN_IDLE` | Số kết nối nhàn rỗi tối thiểu HikariCP (`0` cho Neon scale-to-zero) | `2` |
| `DB_POOL_MAX_SIZE` | Số kết nối tối đa HikariCP | `10` |
| `POSTGRES_HOST` | Host PostgreSQL (Docker local) | `postgres` |
| `POSTGRES_PORT` | Cổng PostgreSQL (Docker local) | `5432` |
| `REDIS_HOST` | Host Redis | `redis` |
| `REDIS_PORT` | Cổng Redis | `6379` |
| `CLERK_ISSUER_URI` | Frontend API URL của Clerk (vd `https://xxx.clerk.accounts.dev`); JWKS lấy từ `{issuer}/.well-known/jwks.json` | _(bắt buộc để đăng nhập)_ |
| `CLERK_SECRET_KEY` | Secret key `sk_...` — dùng cho JIT provisioning | _(tùy chọn)_ |
| `CLERK_WEBHOOK_SECRET` | Signing secret `whsec_...` của endpoint `/api/v1/webhooks/clerk` | _(bắt buộc để nhận webhook)_ |
| `CORS_ALLOWED_ORIGINS` | Danh sách origin frontend được phép gọi API, phân cách bằng dấu phẩy. Dùng đúng giao thức, tên miền và cổng, không thêm đường dẫn. | `http://localhost:5173,http://localhost:3000` |
| `CLOUDINARY_CLOUD_NAME` | Tên cloud Cloudinary lưu ảnh sản phẩm và logo thương hiệu tải lên từ trang quản trị | _(trống; thiếu thì trả `503 MEDIA_STORAGE_UNAVAILABLE`)_ |
| `CLOUDINARY_API_KEY` | API key xác thực Cloudinary Upload API | _(trống)_ |
| `CLOUDINARY_API_SECRET` | API secret xác thực Cloudinary Upload API (tuyệt đối không commit lên Git) | _(trống)_ |

---

*Soopi Shop Backend — UIT, Nhóm 16*
