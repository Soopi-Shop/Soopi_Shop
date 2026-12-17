# N1-40 — Thanh toán thử nghiệm (Sandbox & Mock Payment Fallback)

Tham chiếu: Schedule A26 · WBS 1.4.3.4 · BF-04 · FR-ORD-05 · Risk R-06.

## Phạm vi

- Hoàn thiện luồng thanh toán thử nghiệm **VNPay Sandbox (`VNPAY_SANDBOX`)** kết hợp chế độ dự phòng **Mock Payment nội bộ (`MOCK_GATEWAY`)** và chuyển đổi sang **COD** cho demo & UAT:
  - **Chuyển hướng thanh toán (`VnPayGateway`):** ký tham số HMAC-SHA512 (`VnPaySignature`) theo múi giờ `Asia/Ho_Chi_Minh`, tạo URL chuyển hướng và trả về qua `POST /api/v1/checkout/orders` hoặc `POST /api/v1/orders/{orderId}/payments`.
  - **Dự phòng Mock Payment (`Risk R-06`):**
    - Khi `VNPAY_ENABLED=false` hoặc cấu hình VNPay chưa đầy đủ (`!hasVnPayConfiguration()`), nếu `MOCK_PAYMENT_ENABLED=true` và profile thuộc `!prod & !production & (dev | test | uat)`, `PaymentService.resolveProvider` tự động chuyển sang `MOCK_GATEWAY`.
    - `MockPaymentController` bị vô hiệu hóa trên Production (`!prod & !production`).
  - **Webhook / Callback & Idempotency:**
    - `GET /api/v1/payments/vnpay/ipn` (Public): xác minh chữ ký `vnp_SecureHash`, `vnp_TmnCode`, số tiền `vnp_Amount` (×100), khóa dòng `payments FOR UPDATE`, cập nhật `payments.status` (`SUCCESS` / `FAILED`), `paid_at`, `raw_callback_payload` (JSONB) và `orders.payment_status` (`PAID` / `FAILED`). Nếu webhook lặp hoặc attempt không còn `PENDING`, trả về `RspCode = "02"` idempotent.
    - `GET /api/v1/payments/vnpay/return` (Public): xác minh chữ ký/số tiền, redirect `303 See Other` về `PAYMENT_FRONTEND_RESULT_URL` (mặc định dev: `http://localhost:5173/payment/result`) kèm `orderId`, `paymentStatus`, `gatewayResponseCode`.
  - **Thử lại / Chuyển sang COD mượt mà (`PaymentService.createAttempt`, `PaymentActionPanel`, `PaymentResult`):**
    - Khi khách thử lại hoặc đổi phương thức từ một attempt `PENDING` cũ (ví dụ Sandbox gián đoạn), backend tự đóng attempt cũ sang `FAILED` (`failPendingAttempts`), cập nhật `orders.payment_method` + `payment_status = 'UNPAID'` và tạo attempt mới.
    - Giao diện `/checkout` và `/payment/result` dùng chung `PaymentActionPanel` hỗ trợ mô phỏng `MOCK_GATEWAY`, **Thử lại thanh toán** và **Chuyển sang thanh toán khi nhận hàng (COD)**.

## API

| Method & Path | Quyền | Ghi chú |
| --- | --- | --- |
| `POST /api/v1/orders/{orderId}/payments` | `CUSTOMER` | Body `{ provider: 'VNPAY_SANDBOX' | 'MOCK_GATEWAY' | 'COD' }`. Tái sử dụng idempotent nếu cùng provider `PENDING`, hoặc thay thế attempt cũ khi đổi provider. |
| `POST /api/v1/payments/{paymentId}/mock-result` | `CUSTOMER` (non-prod) | Body `{ result: 'SUCCESS' | 'FAILED' }`. Cập nhật `payments` và `orders.payment_status`. |
| `GET /api/v1/payments/vnpay/ipn` | Public | Callback IPN VNPay Sandbox, idempotent (`RspCode`: `00`, `02`, `04`, `97`, `99`). |
| `GET /api/v1/payments/vnpay/return` | Public | Return URL VNPay Sandbox, redirect `303` về `/payment/result`. |

## Kiểm thử tự động

- **Backend:** `VnPaySignatureTest`, `PaymentServiceTest`, `PaymentControllerTest`, `PaymentPostgresTest` (bắt buộc không skip trên CI trong `.github/workflows/ci.yml`).
- **Frontend:** `frontend/tests/checkout.test.mjs`, `frontend/tests/payment-result.test.mjs`, `npm run lint`, `npm run build`.
