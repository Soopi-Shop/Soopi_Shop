# N1-37 — Đánh giá sản phẩm và quản lý review

Tham chiếu: `Schedule A22 | WBS 1.4.3.3, 1.4.4.4 | BF-05, BF-08 | FR-REV-01, FR-REV-02, FR-OMS-03 | BR-REV-01`.

## Phạm vi triển khai

- **Khách hàng (`CUSTOMER`)**:
  - Kiểm tra điều kiện đánh giá cho một sản phẩm dựa trên các đơn hàng ở trạng thái `COMPLETED` chưa được đánh giá (`GET /api/v1/products/{productId}/reviews/eligibility`).
  - Gửi đánh giá 1–5 sao kèm nhận xét tùy chọn (tối đa 2000 ký tự) cho sản phẩm thuộc đơn hàng `COMPLETED` của chính mình (`API-REV-02`: `POST /api/v1/products/{productId}/reviews`).
  - Tự động gắn nhãn `is_verified_purchase = TRUE` (`"Đã mua hàng tại Soopi Shop"`), chặn đánh giá ảo hoặc trùng lặp theo `(user_id, product_id, order_id)`.
  - Tự động tính lại `products.avg_rating` và `products.review_count` trong cùng transaction với khóa dòng `products FOR UPDATE`.
- **Quản trị viên (`ADMIN`)**:
  - Xem danh sách toàn bộ đánh giá có phân trang và bộ lọc theo trạng thái hiển thị (`visible`), số sao (`rating`), sản phẩm (`productId`) và từ khóa (`keyword`) qua `GET /api/v1/admin/reviews`.
  - Ẩn/hiện đánh giá vi phạm hoặc spam qua `API-ADM-REV-01` (`PATCH /api/v1/admin/reviews/{reviewId}/visibility`). Khi ẩn hoặc hiển thị lại, hệ thống tự động tính lại `products.avg_rating` và `products.review_count` chỉ trên các đánh giá có `is_visible = TRUE`.
- **Không thay đổi DB Schema**: dùng trực tiếp bảng `reviews` (`V1__initial_schema.sql`), khóa ngoại `ON DELETE RESTRICT` (`V2__integrity_hardening.sql`), constraint `uq_reviews_user_product_order` và partial index `idx_reviews_product_visible_created`.

## API và phân quyền RBAC

| Endpoint | Method | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `/api/v1/products/{idOrSlug}/reviews` | `GET` | Công khai (Guest+) | Danh sách đánh giá `is_visible = TRUE` (đã có từ `N1-31`). |
| `/api/v1/products/{productId}/reviews/eligibility` | `GET` | `CUSTOMER` | Trả về danh sách đơn hàng `COMPLETED` hợp lệ chưa được đánh giá cho sản phẩm. |
| `/api/v1/products/{productId}/reviews` | `POST` | `CUSTOMER` | Gửi đánh giá Verified Purchase (`201 Created`). |
| `/api/v1/admin/reviews` | `GET` | `ADMIN` | Danh sách kiểm duyệt đánh giá có lọc & phân trang. |
| `/api/v1/admin/reviews/{reviewId}/visibility` | `PATCH` | `ADMIN` | Bật/tắt `is_visible` và đồng bộ lại điểm sao trung bình sản phẩm. |

## Mã lỗi bổ sung (`ErrorCode`)

- `REV_NOT_FOUND` (`404 Not Found`): Không tìm thấy đánh giá.
- `REV_NOT_VERIFIED_PURCHASE` (`403 Forbidden`): Khách hàng chưa có đơn hàng `COMPLETED` chứa sản phẩm (`BR-REV-01`).
- `REV_ALREADY_REVIEWED` (`409 Conflict`): Khách hàng đã đánh giá sản phẩm này cho đơn hàng tương ứng (`uq_reviews_user_product_order`).

## Giao diện Frontend

- **Trang chi tiết sản phẩm (`/products/:idOrSlug` — `frontend/src/pages/ProductDetail.tsx`)**:
  - Chuẩn hóa nhãn xác thực thành `"Đã mua hàng tại Soopi Shop"`.
  - Tích hợp `ReviewComposer`: tự kiểm tra điều kiện theo `currentUserId` (cô lập cache), cho chọn đơn hàng `COMPLETED` nếu có nhiều đơn, chọn 1–5 sao, nhập nhận xét, và invalidate đồng thời danh sách review + chi tiết sản phẩm sau khi gửi thành công.
- **Trang kiểm duyệt đánh giá (`/admin/reviews` — `frontend/src/pages/AdminReviews.tsx`)**:
  - Bảo vệ bởi `RequireAdmin` (chặn `GUEST`, `CUSTOMER`, `STAFF`), gắn menu `"Đánh giá"` trong `AdminLayout` chỉ dành cho `ADMIN`.
  - Cho phép lọc theo trạng thái ẩn/hiện, số sao, từ khóa và thao tác Ẩn / Hiển thị lại kèm thông báo phản hồi.

## Kiểm thử

- **Backend**:
  - `ReviewServiceTest`: kiểm tra validation, chuẩn hóa comment, `BR-REV-01`, map lỗi trùng `uq_reviews_user_product_order`, và kiểm tra quyền/khóa tài khoản.
  - `ReviewControllerTest`: kiểm tra RBAC đầy đủ (`Guest`, `Customer`, `Staff`, `Admin`, `Locked`) và HTTP status code / ErrorCode.
  - `ReviewPostgresTest`: kiểm thử tích hợp trên PostgreSQL 16 + Flyway thật, xác nhận `BR-REV-01`, chống trùng lặp, đồng bộ `avg_rating` / `review_count` khi tạo mới và khi Admin ẩn/hiện.
- **Frontend**:
  - `frontend/tests/review.test.mjs`: kiểm thử JSDOM luồng Guest, Customer gửi đánh giá hợp lệ, Admin lọc & ẩn/hiện đánh giá, và chặn `STAFF` bằng `RequireAdmin`.
