# N1-34 — Giỏ hàng, cập nhật số lượng, kiểm tra tồn kho

Tham chiếu: Schedule A19 · WBS 1.4.3.2 · BF-03 · FR-CART-01, FR-CART-02, FR-CART-04 · BR-CART-01 · API-CART-01..05.

## Phạm vi

- API giỏ hàng cho **Customer** (lưu trên PostgreSQL 16 qua bảng `carts`, `cart_items` trong `V1__initial_schema.sql`, kèm bảng `cart_sync_batches` trong `V4__cart_sync_batches.sql` lưu `sync_id` và `warnings_json` để mỗi đợt đồng bộ chỉ áp dụng tối đa 1 lần và trả lại đủ cảnh báo khi retry).
- Mọi thao tác ghi giỏ hàng (`POST /cart/items`, `PATCH /cart/items/{id}`, `POST /cart/sync`) đều khóa dòng `carts FOR UPDATE` trước rồi mới khóa & đọc tồn kho `product_variants FOR SHARE OF v` (sắp xếp `v.id ASC` khi đồng bộ nhiều SKU) để phối hợp nhất quán với luồng cập nhật tồn kho và tránh deadlock.
- Hỗ trợ **Guest** thêm/sửa/xóa giỏ tạm lưu ở `localStorage` (`soopi.guest_cart.v1`), nhưng **100% đơn giá, giảm giá, tồn kho khả dụng và tổng tiền được tính & xác thực ở Backend** qua `POST /api/v1/cart/quote` (`BR-CART-01`), và tự động đồng bộ vào CSDL qua `POST /api/v1/cart/sync` kèm mã đợt duy nhất `syncId` ngay khi đăng nhập tài khoản Customer:
  - Khi thành công chỉ xác nhận/trừ đúng các mục thuộc đợt đã gửi **đúng một lần cho mỗi `syncId` trên toàn bộ các tab** (ghi nhận `soopi.guest_cart_acked_sync_ids.v1`), giữ nguyên các SKU hoặc số lượng mới thêm từ tab khác để tiếp tục đồng bộ đợt kế tiếp. Toàn bộ thao tác sửa giỏ tạm (`addEntry`, `setEntryQuantity`, `removeEntry`, `pruneVariants`, `replaceEntries`, `clear`) và thao tác đồng bộ (`beginSyncBatch`, `acknowledgeSyncBatch`) dùng chung một khóa liên tab (`navigator.locks` với tên `soopi.guest_cart_sync_lock.v1`, fallback sang thuật toán Lamport Fast Mutual Exclusion trên các thanh ghi `localStorage` kèm TTL) và luôn đọc lại `localStorage` bên trong khóa trước khi ghi để tránh ghi đè lẫn nhau hoặc hai tab cùng vào vùng găng từ trạng thái khóa trống.
  - Khi đồng bộ lỗi mạng/server, giỏ tạm và `syncId` của đợt đang chờ được giữ nguyên; trang `/cart` hiển thị rõ số món chưa được chuyển (không báo nhầm giỏ trống) kèm nút **Thử đồng bộ lại** gọi đúng `POST /api/v1/cart/sync` với cùng `syncId`.
- Trang `/cart` hiển thị danh sách sản phẩm trong giỏ, ảnh, biến thể/SKU, giá bán/giá niêm yết, tăng/giảm/nhập số lượng, xóa dòng, cảnh báo tồn kho kèm nút **"Đặt về tối đa (X)"** và bảng tổng hợp giá trị thanh toán tạm tính (`originalSubtotal`, `productDiscount`, `subtotalAmount`).
- Nút tái sử dụng `AddToCartButton` đã gắn lên trang danh sách `/products` (hỗ trợ thêm nhanh nếu sản phẩm có 1 biến thể còn hàng, hoặc mở bộ chọn biến thể + số lượng trực tiếp).
- Ngoài phạm vi: áp dụng mã Voucher (`N1-35` — `POST /api/v1/cart/apply-voucher`) và đặt hàng Checkout (`N1-38` — `POST /api/v1/orders/checkout`).

## API

| Mã | Method & Path | Quyền | Ghi chú |
| --- | --- | --- | --- |
| API-CART-01 | `GET /api/v1/cart` | `CUSTOMER` | Trả về giỏ hiện tại (hoặc giỏ rỗng nếu chưa có), đối chiếu giá `sale_price`/`list_price` và tồn kho `stock_quantity` thực tế; tự cảnh báo nếu tồn kho giảm thấp hơn số lượng trong giỏ hoặc sản phẩm ngừng bán. |
| API-CART-02 | `POST /api/v1/cart/items` | `CUSTOMER` | Body `{ variantId, quantity }` (`quantity >= 1`). Cộng dồn số lượng nếu biến thể đã có trong giỏ; khóa dòng `carts FOR UPDATE` chống race condition; vượt tồn kho trả `409 CART_EXCEEDS_STOCK` kèm `error.metadata.availableStock`. |
| API-CART-03 | `PATCH /api/v1/cart/items/{cartItemId}` | `CUSTOMER` | Body `{ quantity }` (`quantity >= 1`). Kiểm tra quyền sở hữu `cartItemId` (`404 CART_ITEM_NOT_FOUND`), trạng thái hoạt động (`422 CART_ITEM_INACTIVE`) và tồn kho (`409 CART_EXCEEDS_STOCK` kèm `availableStock`). |
| API-CART-04 | `DELETE /api/v1/cart/items/{cartItemId}` | `CUSTOMER` | Xóa dòng hàng thuộc sở hữu user và trả về `200 OK` kèm `CartResponse` mới nhất. |
| API-CART-05 | `POST /api/v1/cart/sync` | `CUSTOMER` | Body `{ syncId, items: [{ variantId, quantity }] }` (tối đa 50; chấp nhận `syncId` qua body hoặc header `Idempotency-Key`, bắt buộc khi `items` không rỗng). Ghi nhận `(cart_id, sync_id)` trong `cart_sync_batches` cùng giao dịch để mỗi đợt chỉ áp dụng đúng một lần; gộp giỏ tạm Guest vào giỏ CSDL, tự kẹp số lượng không vượt tồn kho, tôn trọng giới hạn 50 loại SKU/giỏ, bỏ qua mục ngừng bán/hết hàng (không lộ tên sản phẩm ẩn) và trả về danh sách `warnings[]`. |
| *(Helper)* | `POST /api/v1/cart/quote` | Public | Tính tạm giá/giảm giá/tổng tiền và đối chiếu tồn kho thực tế từ DB cho giỏ tạm Guest mà không ghi CSDL (`BR-CART-01`). Không trả chi tiết sản phẩm/SKU bị ẩn hoặc ngừng kinh doanh (chống rò rỉ dữ liệu catalog ẩn). |
| *(Helper)* | `GET /api/v1/products/{productId}/variants` | Public | Trả về danh sách biến thể `is_active = TRUE` của sản phẩm đang hiển thị (có ít nhất 1 biến thể `is_active`) phục vụ chọn biến thể khi thêm giỏ từ `/products`. |

### Mã lỗi bổ sung (`ErrorCode`)

- `CART_EXCEEDS_STOCK` (`409 Conflict`): trả kèm `error.metadata.availableStock` (và `currentInCart` khi cộng dồn).
- `CART_ITEM_INACTIVE` (`422 Unprocessable Entity`): biến thể `is_active = FALSE`, sản phẩm `INACTIVE`, hoặc danh mục/thương hiệu ẩn.
- `CART_ITEM_NOT_FOUND` (`404 Not Found`): dòng giỏ hàng không tồn tại hoặc không thuộc quyền sở hữu của user hiện tại.
- `CART_EMPTY` (`422 Unprocessable Entity`): chuẩn bị sẵn cho `N1-35` (apply-voucher) và `N1-38` (checkout).
- `CART_LIMIT_EXCEEDED` (`422 Unprocessable Entity`): giỏ hàng vượt quá giới hạn tối đa 50 loại SKU khác nhau (`error.metadata.maxItems`).

## Bàn giao cho các task liên quan

- **N1-31 (PR #11 — Trang chi tiết sản phẩm) & N1-33 (So sánh sản phẩm):** Có thể dùng trực tiếp `<AddToCartButton productId={product.id} variantId={selectedVariant.id} availableStock={selectedVariant.stockQuantity} inStock={selectedVariant.stockQuantity > 0} quantity={qty} />` mà không cần gọi lại API lấy biến thể.
- **N1-35 (Voucher — Lương Phúc Khang):** Ghép `POST /api/v1/cart/apply-voucher` vào bảng **Tổng hợp thanh toán** trên `frontend/src/pages/Cart.tsx`, sử dụng `subtotalAmount` từ `GET /api/v1/cart` và mã lỗi `CART_EMPTY` đã khai báo sẵn.
- **N1-38 (Checkout — Việt Hồ Quốc):** Đọc toàn bộ `cart_items` của user từ `carts`, kiểm tra `CART_EMPTY` / `CART_ITEM_INACTIVE` / tồn kho `FOR UPDATE`, tạo đơn và xóa `cart_items` trong cùng ACID Transaction. Route `/checkout` trong `frontend/src/App.tsx` đã có sẵn để thay bằng trang Checkout thực tế.

## Kiểm thử tự động

- **Backend (`./mvnw verify`, Java 21 + Docker):**
  - `CartServiceTest`: chặn role khác `CUSTOMER`, tính toán `BR-CART-01`, cộng dồn vượt tồn kho trả `availableStock`, biến thể hết hàng/ngừng bán, đồng bộ Guest cart kẹp tồn kho, quote Guest cart.
  - `CartControllerTest`: RBAC (Guest `401`, Staff/Admin `403`, Customer `200`), Bean Validation (`400`), `409 CART_EXCEEDS_STOCK` có `error.metadata.availableStock`, public `/cart/quote` và `/products/{id}/variants`.
  - `CartPostgresTest` (Testcontainers PostgreSQL 16 + Flyway thật): CRUD giỏ hàng, cộng dồn SKU, phân tách sở hữu giữa 2 user, phát hiện tồn kho giảm đột ngột khi đọc giỏ, đồng bộ giỏ tạm kẹp tồn kho và bỏ qua sản phẩm ngừng bán.
- **Frontend (`npm test`):**
  - `frontend/tests/cart.test.mjs`: kiểm tra request API + Authorization header, phân nhánh lỗi theo `error.code` và `availableStock`, store giỏ tạm Guest, render trang `/cart` (rỗng, có giảm giá, vượt tồn kho khóa nút Checkout, Guest nhắc đăng nhập, Staff/Admin bị chặn) và badge số lượng trên `MainLayout`.
