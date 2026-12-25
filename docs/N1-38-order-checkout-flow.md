# N1-38 — Checkout, tạo đơn hàng và lưu snapshot giá

Tham chiếu: Schedule A24 · WBS 1.4.3.3, 1.4.3.4 · BF-04 · FR-ORD-01, FR-ORD-02, FR-ORD-03, FR-ORD-04 · BR-ORD-01, BR-ORD-02.

## Phạm vi

- Xây dựng luồng **Checkout** cho **Customer** đã đăng nhập tại `/checkout` và các endpoint `/api/v1/checkout/*`:
  - **Chọn địa chỉ giao hàng (`FR-ORD-01`):** chọn địa chỉ đã lưu trong `user_addresses` (mặc định chọn địa chỉ `is_default = TRUE`) hoặc nhập địa chỉ giao hàng mới ngay trên form cùng ghi chú giao hàng (`note`).
  - **Chọn phương thức thanh toán (`FR-ORD-02`):** hỗ trợ `COD` (Thanh toán khi nhận hàng) và `SANDBOX` (Thanh toán trực tuyến qua cổng `VNPAY_SANDBOX`, tự động kích hoạt chế độ dự phòng `MOCK_GATEWAY` nội bộ ở profile `dev`/`test`/`uat` nếu Sandbox không khả dụng, hoặc cho phép chuyển sang `COD`).
  - **Xác minh giỏ hàng, voucher và khóa dòng tồn kho trong một ACID Transaction duy nhất (`FR-ORD-03`, `BR-ORD-01`):**
    - Toàn bộ bước đặt hàng (`CheckoutService.createOrder`) chạy trong `@Transactional` trên PostgreSQL 16.
    - Khóa giỏ hàng `carts` (`FOR UPDATE`), khóa danh sách mặt hàng trong giỏ cùng biến thể và sản phẩm (`FOR UPDATE OF ci, pv, p` sắp theo `pv.id, ci.id` để tránh deadlock), và khóa voucher (`FOR UPDATE`) nếu có áp dụng mã.
    - Kiểm tra điều kiện sản phẩm/biến thể (`products.status = 'ACTIVE'`, `product_variants.is_active = TRUE`) và `stock_quantity >= quantity`. Nếu hết hàng hoặc không đủ tồn kho, ném `BusinessException(ErrorCode.CHECKOUT_OUT_OF_STOCK)` kèm `variantId` và `availableQuantity` để rollback toàn bộ transaction.
    - Tầng CSDL áp ràng buộc `CHECK (stock_quantity >= 0)` kết hợp câu lệnh cập nhật điều kiện `WHERE id = ? AND stock_quantity >= ?`, bảo đảm không phát sinh tồn kho âm kể cả khi nhiều khách đặt cùng lúc (**BR-ORD-01**).
  - **Tạo đơn `PENDING`, lưu Snapshot giá và trừ kho (`FR-ORD-04`, `BR-ORD-02`):**
    - Tạo bản ghi `orders` ở trạng thái `PENDING`, `payment_status = 'UNPAID'`, kèm bản ghi lịch sử đầu tiên trong `order_status_history`.
    - Lưu cứng Snapshot vào `order_items`: `product_name_snapshot`, `variant_name_snapshot`, `sku_snapshot`, `list_price_snapshot`, `unit_price_snapshot` (lấy từ `sale_price` tại thời điểm đặt), `quantity`, `line_subtotal`. Khi giá hoặc tên sản phẩm/biến thể trên Catalog thay đổi sau này, đơn giá và tổng tiền của đơn hàng đã đặt không bị thay đổi (**BR-ORD-02**).
    - Trừ `product_variants.stock_quantity`, ghi nhật ký `inventory_transactions` với `transaction_type = 'ORDER_DEDUCT'`, tăng `vouchers.used_count` (nếu có voucher, bảo đảm `used_count < usage_limit` và còn hạn), tạo bản ghi `payments` (đối với `COD`) hoặc khởi tạo giao dịch thanh toán (đối với `SANDBOX`), và xóa sạch `cart_items`.
- **Chống đặt đơn trùng lặp (Idempotency):**
  - Header `Idempotency-Key` bắt buộc trên `POST /api/v1/checkout/orders`, điều phối bởi `CheckoutIdempotencyService` trên Redis (lưu trạng thái `PROCESSING`/`COMPLETED` theo SHA-256 fingerprint của request) kết hợp cột `idempotency_key`, `idempotency_request_hash` và unique index `uq_orders_user_idempotency_key` trong `V5__checkout_idempotency.sql` để an toàn cả khi Redis mất khóa hoặc restart.
- **Tích hợp với `N1-34` (Cart) & `N1-35` (Voucher):**
  - Hợp nhất nhánh `feat/cart-management` vào `feat/order-checkout-flow`; chuyển migration idempotency sang `V5__checkout_idempotency.sql` để không xung đột với `V4__cart_sync_batches.sql`.
  - Trang `/cart` liên kết trực tiếp sang `/checkout`; sau khi tạo đơn thành công, `Checkout.tsx` xóa cache `cartQueryKey(currentUserId)` để badge số lượng giỏ hàng trên `MainLayout` cập nhật ngay lập tức mà vẫn giữ màn hình xác nhận đơn hàng.

## API

| Method & Path | Quyền | Ghi chú |
| --- | --- | --- |
| `GET /api/v1/checkout/context` | `CUSTOMER` | Trả về danh sách `addresses`, `items` hiện có trong giỏ, `subtotal`, `shippingFee` và `finalTotal` (chưa áp voucher) tính ở Backend. |
| `POST /api/v1/checkout/preview` | `CUSTOMER` | Body `{ voucherCode }`. Kiểm tra hiệu lực voucher (active, hạn dùng, lượt tổng, lượt mỗi user `per_user_limit`, danh mục áp dụng, `min_order_value`) và trả về `{ subtotal, voucherDiscount, shippingFee, finalTotal }`. Voucher theo danh mục áp dụng cho cả danh mục con đang hoạt động; `min_order_value` xét trên toàn giỏ. |
| `POST /api/v1/checkout/orders` | `CUSTOMER` | Yêu cầu header `Idempotency-Key`. Body `{ addressId | newAddress, paymentMethod: 'COD' | 'SANDBOX', voucherCode?, note? }`. Thực thi toàn bộ ACID Transaction đặt hàng và trả về `{ order, paymentAttempt }`. |
| `POST /api/v1/orders/{orderId}/payments` | `CUSTOMER` | Khởi tạo lại phiên thanh toán hoặc chuyển đổi sang `COD` khi thanh toán Sandbox thất bại. |
| `POST /api/v1/payments/{paymentId}/mock-result` | `CUSTOMER` (non-prod) | Mô phỏng kết quả `SUCCESS` / `FAILED` cho `MOCK_GATEWAY` ở môi trường `dev`/`test`/`uat`. |

**Phí vận chuyển (G-01, chờ PO xác nhận):** 0 ₫ nếu `subtotal` trước voucher từ 2.000.000 ₫, ngược lại 30.000 ₫. `ShippingFee` dùng chung cho giỏ hàng và checkout.

### Mã lỗi chính (`ErrorCode`)

- `CHECKOUT_CART_EMPTY` (`409 Conflict`): giỏ hàng trống khi preview hoặc đặt mua.
- `CHECKOUT_ADDRESS_INVALID` (`400 Bad Request`): thiếu hoặc truyền đồng thời cả `addressId` và `newAddress`, hoặc `addressId` không thuộc về customer.
- `CHECKOUT_OUT_OF_STOCK` (`409 Conflict`): biến thể hết hàng hoặc sản phẩm/biến thể ngừng kinh doanh (kèm `variantId`, `availableQuantity`), kích hoạt rollback toàn bộ transaction.
- `CHECKOUT_VOUCHER_INVALID` (`409 Conflict`): voucher không tồn tại, hết hạn, hết lượt dùng tổng/cá nhân, sai danh mục hoặc chưa đạt giá trị tối thiểu.
- `CHECKOUT_IDEMPOTENCY_KEY_REQUIRED` (`400 Bad Request`), `CHECKOUT_IDEMPOTENCY_KEY_REUSED` (`409 Conflict`), `CHECKOUT_REQUEST_IN_PROGRESS` (`409 Conflict`), `CHECKOUT_IDEMPOTENCY_UNAVAILABLE` (`503 Service Unavailable`).

## Kiểm thử tự động

- **Backend** (`$env:JAVA_HOME = 'C:\Program Files\Java\jdk-21.0.12.1'; .\mvnw.cmd clean test`, Java 21 + Docker):
  - `CheckoutServiceTest`: kiểm tra logic tính giá, kiểm tra voucher, địa chỉ, trạng thái giỏ và xử lý hết hàng.
  - `CheckoutServicePostgresTest` (Testcontainers PostgreSQL 16 + Flyway `V1`–`V5`):
    - `checkoutSnapshotsCurrentPricesAndConsumesStockAndVoucherAtomically`: xác minh lưu Snapshot `order_items`, trừ kho, ghi `inventory_transactions`, tăng `used_count`, xóa giỏ hàng và bất biến giá đơn hàng sau khi cập nhật tên/giá Catalog (**BR-ORD-02**).
    - `insufficientStockCreatesNoPartialOrderOrInventoryChanges`: rollback toàn bộ khi thiếu tồn kho (**BR-ORD-01**).
    - `simultaneousCheckoutsCannotSellTheLastUnitTwice`: hai luồng đồng thời tranh mua 1 sản phẩm cuối cùng qua `CountDownLatch`; chỉ 1 đơn thành công, 1 đơn nhận `CHECKOUT_OUT_OF_STOCK`, tồn kho dừng ở `0` (**BR-ORD-01**).
    - `repeatedCheckoutKeyReturnsTheOriginalOrderWithoutRepeatingInventoryEffects` & `sameCheckoutKeyWithDifferentRequestFingerprintIsRejected`.
  - `CheckoutIdempotencyServiceTest` & `CheckoutIdempotencyRedisTest`: xác minh idempotency qua Redis và Lua scripts.
  - `PaymentServiceTest` & `VnPaySignatureTest`: kiểm tra tạo giao dịch `COD`/`VNPAY_SANDBOX`/`MOCK_GATEWAY` và chữ ký VNPay.
- **Frontend** (`npm run lint`, `npm test`, `npm run build`):
  - `frontend/tests/checkout.test.mjs`: kiểm tra gọi API `/checkout/context`, `/checkout/preview`, `/checkout/orders` (kèm header `Authorization` và `Idempotency-Key`), render địa chỉ/biến thể/phương thức thanh toán, và submit đơn hàng làm mới cache `['cart', userId]` đồng thời giữ màn hình xác nhận đơn hàng.
