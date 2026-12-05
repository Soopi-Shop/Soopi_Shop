# 🛍️ Soopi Shop - Frontend

Các màn hình quản trị catalog: `/admin/products`, `/admin/categories`, `/admin/brands`. Xem [hướng dẫn N1-30](../docs/N1-30-admin-catalog-management.md).

Màn hình quản lý tài khoản: `/admin/users` (chỉ Admin). Xem [hướng dẫn N1-29](../docs/N1-29-admin-account-management.md).

Giao diện người dùng (Frontend) cho nền tảng thương mại điện tử **Soopi Shop**, được xây dựng với kiến trúc hiện đại, tối ưu hiệu năng và trải nghiệm người dùng bằng **React 19**, **TypeScript** và **Vite**.

---

## 📖 Tổng quan dự án

Frontend của **Soopi Shop** đảm nhận vai trò hiển thị giao diện mua sắm trực tuyến, quản lý giỏ hàng, đặt hàng, quản lý sản phẩm và tích hợp cơ chế xác thực người dùng.

### Các tính năng chính:
- 🚀 **Tốc độ tải vượt trội:** Sử dụng Vite 8 với quy trình bundling siêu tốc.
- 🔐 **Xác thực bảo mật:** Tích hợp Clerk Authentication quản lý đăng nhập, phân quyền người dùng và bảo vệ route.
- 🎨 **Giao diện hiện đại & linh hoạt:** Thiết kế responsive chuẩn UI/UX với Tailwind CSS v4.
- ⚡ **Quản lý trạng thái thông minh:** Kết hợp Zustand (client state) và TanStack React Query v5 (server state caching & synchronization).
- 🛡️ **Kiểu dữ liệu an toàn:** TypeScript nghiêm ngặt kết hợp với Zod để xác thực dữ liệu API.

---

## 🛠️ Công nghệ sử dụng

| Công nghệ | Phiên bản | Vai trò |
| :--- | :--- | :--- |
| **React** | `^19.3` | Thư viện xây dựng giao diện người dùng |
| **TypeScript** | `~7.0` | Ngôn ngữ lập trình có kiểu tĩnh |
| **Vite** | `^8.3` | Build tool và development server siêu nhanh |
| **Tailwind CSS** | `^4.3` | CSS framework thiết kế giao diện theo utility classes |
| **Zustand** | `^5.1` | Quản lý global state nhẹ và linh hoạt |
| **TanStack React Query** | `^5.108` | Quản lý, cache và đồng bộ dữ liệu server |
| **Axios** | `^1.21` | HTTP client giao tiếp với REST API |
| **Clerk React** | `^6.19` | Dịch vụ xác thực và quản lý tài khoản người dùng |
| **Zod** | `^4.6` | Schema validation cho dữ liệu và form |
| **Nginx** | `1.27-alpine` | Web server phục vụ static assets trong container Production |
| **Docker & Docker Compose** | Latest | Đóng gói và chạy ứng dụng độc lập môi trường |

---

## ⚙️ Biến môi trường

Nội dung cấu hình trong `.env`:

```env
# Clerk Authentication Publishable Key
VITE_CLERK_PUBLISHABLE_KEY=pk_test_xxxxxxxxxxxxxxxxxxxxxxxx

# Địa chỉ Backend API
VITE_API_BASE_URL=http://localhost:8000/api/v1
```

> **Lưu ý:** Các biến môi trường cho Vite bắt buộc phải có tiền tố `VITE_` để có thể truy cập được từ mã nguồn frontend qua `import.meta.env`.

---

API base URL phải bao gồm `/api/v1` (ví dụ `http://localhost:8000/api/v1`); các lời gọi Axios dùng đường dẫn tương đối như `/users/me`, không thêm lại prefix.

## Phân quyền giao diện admin

Các route `/admin/*` chờ Clerk và `GET /api/v1/users/me` tải xong, chỉ hiển thị cho tài khoản có `role = ADMIN` và `status = ACTIVE` từ DB. Role nằm trong `data` của `ApiResponse`. Frontend không dùng Clerk metadata để quyết định quyền. Cache profile được tách theo session; khi API lỗi hoặc chưa tải xong, giao diện admin không được hiển thị.

Khi thiếu publishable key hoặc dùng giá trị mẫu, trang chủ chạy ở chế độ fallback, ẩn các thành phần Clerk và chặn toàn bộ route admin. Axios lấy token còn hiệu lực từ Clerk trước mỗi request, thay vì lưu một JWT cho cả phiên.

Backend trên `main` (sau PR #4) đã thực thi RBAC trong `SecurityConfig`: `/api/v1/admin/**` yêu cầu ADMIN; `/api/v1/staff/**` yêu cầu STAFF hoặc ADMIN. `ClerkJwtAuthenticationConverter` lấy role từ `users.role` trong DB, không lấy từ Clerk token/metadata. Guard frontend chỉ kiểm soát giao diện; backend vẫn quyết định quyền của mỗi request. Nhánh này đã đồng bộ main, bao gồm backend RBAC và endpoint profile của PR #4.

### Phạm vi N1-27 và luồng xác thực

Task gồm Header, Footer, Navigation, Sidebar Admin responsive và đăng ký/đăng nhập/đăng xuất qua Clerk; không yêu cầu một trang tài khoản tự xây riêng. Header có nút Đăng ký và Đăng nhập mở modal Clerk. Khi đã đăng nhập, người dùng có UserButton và nút Đăng xuất ở cả cửa hàng và khu vực admin. Clerk hiển thị lỗi xác thực trong form; lỗi đăng xuất được hiển thị bằng thông báo trên trang.

Lỗi API 401, 403, lỗi máy chủ và lỗi kết nối có thông báo tiếng Việt trên giao diện. Khi tải profile thất bại, người dùng có thể nhấn Thử lại. Khách chưa đăng nhập và tài khoản không có quyền nhận được giải thích ngay tại trang quản trị, thay vì bị chuyển trang mà không có thông báo.

### Xác minh giao diện và điều kiện nghiệm thu

- Đã kiểm tra trình duyệt ở các chiều rộng 320, 375, 768 và 1440 px: không tràn ngang; sidebar mobile mở/đóng và tự đóng khi chọn link.
- Đã kiểm tra với Clerk/API giả lập: nút đăng ký/đăng nhập yêu cầu modal, đăng xuất thành công/thất bại, lỗi profile 401/503, thử lại sau lỗi và chặn tài khoản không có quyền từ DB.
- `npm test` kiểm tra role từ DB, cache theo phiên, JWT và thông báo lỗi. `npm run build` và `npm run lint` kiểm tra mã nguồn.
- **Chưa nghiệm thu xác thực thật:** môi trường local đang dùng khóa Clerk mẫu. Trước khi đóng task, cấu hình publishable key thật, bật phương thức đăng ký trong Clerk và chạy backend trong nhánh này. Kiểm tra đăng ký (kèm xác minh email nếu được bật), đăng nhập, đăng xuất trên desktop/mobile; xác nhận request `/api/v1/users/me` có Bearer token và tài khoản ADMIN trong DB vào được `/admin`. Không đưa token, mật khẩu hoặc mã xác minh vào log hay commit.

---

## 💻 Hướng dẫn chạy với NPM

### Yêu cầu hệ thống
- **Node.js**: Phiên bản `v20.x` hoặc `v22.x` trở lên
- **NPM**: Phiên bản `10.x` trở lên

### Cài đặt và khởi chạy

1. **Di chuyển vào thư mục frontend:**
   ```bash
   cd frontend
   ```

2. **Cài đặt các thư viện phụ thuộc:**
   ```bash
   npm install
   ```

3. **Thiết lập biến môi trường:**
   Đảm bảo file `.env.local` đã được tạo và điền đúng thông tin (xem phần [Biến môi trường](#-biến-môi-trường)).

4. **Khởi động server phát triển (Development Server):**
   ```bash
   npm run dev
   ```
   Ứng dụng sẽ chạy tại địa chỉ: **`http://localhost:5173`**

### Các câu lệnh có sẵn

| Lệnh | Chức năng |
| :--- | :--- |
| `npm run dev` | Khởi chạy Vite dev server hỗ trợ Hot Module Replacement (HMR) |
| `npm run build` | Kiểm tra kiểu TypeScript và build ứng dụng tối ưu vào thư mục `dist/` |
| `npm run lint` | Chạy bộ linter Oxlint kiểm tra lỗi mã nguồn |
| `npm test` | Chạy các test xác thực, phân quyền, JWT và thông báo lỗi |
| `npm run preview` | Khởi chạy server local để xem trước bản build từ `dist/` |

---

## 🐳 Hướng dẫn chạy với Docker

Dự án cung cấp sẵn 2 cấu hình Docker riêng biệt phục vụ cho 2 mục đích:
- **Development**: Đồng bộ mã nguồn theo thời gian thực (Hot-reload qua volume mount).
- **Production**: Multi-stage build tối ưu kích thước bundle, phục vụ bằng **Nginx Alpine**.

### 1. Môi trường Development (Hot Reload)

Môi trường này sử dụng `Dockerfile.dev` và `docker-compose.dev.yml`. Thư mục code máy chủ được gắn trực tiếp vào container:

```bash
cd frontend

# Khởi chạy container dev
docker compose -f docker-compose.dev.yml up --build
```

- **Địa chỉ truy cập:** `http://localhost:5173`
- Để chạy nền (detached mode), thêm cờ `-d`:
  ```bash
  docker compose -f docker-compose.dev.yml up -d
  ```

### 2. Môi trường Production (Nginx)

Sử dụng Dockerfile multi-stage để biên dịch TypeScript/Vite thành các file tĩnh, sau đó Nginx phục vụ với cấu hình tối ưu (Gzip, Cache-Control, Security Headers, SPA routing fallback):

```bash
cd frontend

# Khởi chạy container production
docker compose up -d --build
```

- **Địa chỉ truy cập:** `http://localhost:3000`
- Cổng có thể tùy biến thông qua biến môi trường `FRONTEND_PORT` (mặc định là `3000`).

### 3. Dừng và dọn dẹp Containers

- **Dừng container Development:**
  ```bash
  docker compose -f docker-compose.dev.yml down
  ```

- **Dừng container Production:**
  ```bash
  docker compose down
  ```

### 4. Build & Chạy thủ công với Docker CLI

Nếu không sử dụng Docker Compose, có thể dùng lệnh Docker thuần:

#### Chạy Development:
```bash
# Build image dev
docker build -f Dockerfile.dev -t soopi-frontend:dev .

# Run container dev với volume mount
docker run -it --rm \
  -p 5173:5173 \
  -v ${PWD}:/app \
  -v /app/node_modules \
  --name soopi_frontend_dev \
  soopi-frontend:dev
```

#### Chạy Production:
```bash
# Build image production (truyền build-arg nếu cần)
docker build -f Dockerfile \
  --build-arg VITE_API_BASE_URL=http://localhost:8000/api/v1 \
  --build-arg VITE_CLERK_PUBLISHABLE_KEY=pk_test_xxx \
  -t soopi-frontend:prod .

# Run container production qua Nginx
docker run -d --rm \
  -p 3000:80 \
  --name soopi_frontend_prod \
  soopi-frontend:prod
```
