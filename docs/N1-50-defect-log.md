# N1-50 — Defect Log và retest lỗi Blocker/Critical

Tham chiếu: `Schedule A32 (M9) | WBS 1.5.3.2 | Deliverable D6`.

Sổ này gộp lỗi từ các đợt kiểm thử `N1-45`, `N1-46`, `N1-48` và đợt rà soát `N1-50`. Mức độ dùng thang của Quality Management Plan: Blocker, Critical, Major, Minor. Báo cáo cũ dùng Medium/Low, ở đây quy đổi Medium thành Major và Low thành Minor.

## 1. Trạng thái

| Mức độ | Đã đóng | Đã sửa, chờ merge |
| --- | ---: | ---: |
| Blocker | 0 | 0 |
| Critical | 0 | 1 |
| Major | 5 | 2 |
| Minor | 6 | 1 |

**Chưa đủ điều kiện đóng N1-50:**

- `DEF-CHK-01` (Critical) cần được merge.
- UAT nội bộ (`N1-49`) chưa thực hiện; lỗi từ UAT phải được bổ sung vào sổ này.
- Product Owner chưa chốt quy tắc phí ship G-01. Mức độ của các lỗi `N1-50` là đề xuất, chờ nhóm thống nhất.

## 2. Lỗi phát hiện trong N1-50

Bản kiểm thử: `main` tại `c227556`. Nhánh sửa: `fix/n1-50-blocker-critical-defects`. PR sửa: [#31](https://github.com/Soopi-Shop/Soopi_Shop/pull/31).

### DEF-CHK-01 — Checkout không thu phí ship (Critical)

- **Tái hiện:** giỏ hàng dưới 2.000.000 ₫, gọi `POST /api/v1/checkout/preview` hoặc đặt hàng.
- **Mong đợi:** phí ship 30.000 ₫ theo G-01, giống `POST /api/v1/cart/apply-voucher`.
- **Thực tế:** phí ship luôn là 0 ₫, đơn lưu và thanh toán thiếu 30.000 ₫.
- **Sửa:** `ShippingFee` là nơi duy nhất tính phí, dùng chung cho giỏ hàng và checkout. `GET /api/v1/checkout/context` trả thêm `shippingFee`, `finalTotal`; trang `/checkout` hiển thị dòng "Phí vận chuyển".
- **Retest:** `CheckoutServiceTest.shippingIsFreeFromTwoMillionBeforeDiscountInContextAndPreview` (biên 1.999.999 / 2.000.000), `CheckoutServicePostgresTest.orderWithoutVoucherStoresShippingFee`, `checkout.test.mjs`.

### DEF-CHK-02 — Voucher danh mục cha bị từ chối ở checkout (Major)

- **Tái hiện:** voucher áp cho danh mục cha, giỏ có sản phẩm thuộc danh mục con.
- **Mong đợi:** được giảm giá ở cả giỏ hàng và checkout (quy tắc `N1-35`).
- **Thực tế:** giỏ hàng chấp nhận, checkout trả `CHECKOUT_VOUCHER_INVALID`.
- **Sửa:** checkout dùng chung truy vấn cây danh mục đang hoạt động với `VoucherRepository`.
- **Retest:** `CheckoutServicePostgresTest.parentCategoryVoucherGivesTheSameTotalsInCartPreviewAndOrder`, `inactiveChildCategoryIsNotEligibleForParentVoucher`.

### DEF-CHK-03 — Giá trị tối thiểu của voucher tính khác nhau (Major)

- **Tái hiện:** voucher giới hạn danh mục, giỏ có hàng nhiều danh mục; tổng giỏ đạt mức tối thiểu nhưng riêng danh mục đó thì chưa.
- **Mong đợi:** xét mức tối thiểu trên toàn giỏ (quy tắc `N1-35`).
- **Thực tế:** giỏ hàng chấp nhận, checkout từ chối.
- **Sửa:** `CheckoutService` xét `minOrderValue` trên tạm tính toàn giỏ; tiền giảm vẫn chỉ tính trên danh mục hợp lệ.
- **Retest:** `CheckoutServicePostgresTest.voucherMinimumUsesTheWholeCartWhileTheDiscountUsesItsCategory`, `voucherMinimumAboveTheWholeCartIsRejected`.

`DEF-CHK-02` và `DEF-CHK-03` thay cho `NOTE-INT-01` trong báo cáo `N1-46`.

### DEF-TEST-02 — `review.test.mjs` chập chờn (Minor)

- **Tái hiện:** không ổn định; đỏ 1 lần khi chạy cùng lúc với test backend, sau đó đạt 9/9 lần chạy lại.
- **Nguyên nhân (suy luận):** test chờ cố định 35 ms, không đủ khi máy tải nặng.
- **Sửa:** chờ đến khi query và mutation hoàn tất, tối đa 5 giây.
- **Retest:** cả bộ frontend đạt khi chạy cùng lúc với hai tiến trình test backend.

## 3. Lỗi từ các đợt trước

Trạng thái dựa trên báo cáo của từng đợt và PR đã merge. Test tự động của các phần này được chạy lại trong bộ kiểm thử ở mục 4.

| Mã lỗi | Mức độ | Tóm tắt | PR | Trạng thái |
| --- | --- | --- | --- | --- |
| `DEF-CAT-01` | Major | Trang chi tiết thiếu nút thêm vào giỏ | #19 | Closed |
| `DEF-CART-01` | Major | Giỏ hàng thiếu ô áp dụng voucher | #19 | Closed |
| `DEF-CART-02` | Minor | `CartService` không kiểm tra tài khoản bị khóa | #26 | Closed |
| `DEF-CART-03` | Major | Checkout không nhận mã voucher từ giỏ hàng | #26 | Closed |
| `DEF-VCH-01` | Minor | `VoucherService` có thể lỗi khi `query` null | #26 | Closed |
| `DEF-REV-01` | Major | Trang duyệt đánh giá kẹt ở trang rỗng | #26 | Closed |
| `DEF-TEST-01` | Minor | Hai bộ test lỗi khi máy không có Docker | #26 | Closed |
| `DEF-SEC-01` | Major | API quản trị trả 400 thay vì 403 | #28 | Closed |
| `DEF-SEC-02` | Minor | Áp voucher không kiểm tra tài khoản bị khóa | #28 | Closed |
| `DEF-UX-01` | Minor | Ô tìm kiếm bị ẩn trên điện thoại | #28 | Closed |
| `DEF-PERF-01` | Minor | Gói JavaScript ban đầu quá lớn | #28 | Closed |

## 4. Kết quả retest (25/12/2026)

Chạy trên Windows, JDK 21, Docker bật, với mã nguồn của nhánh sửa. Bộ backend được chia nhóm để chạy song song.

| Bộ kiểm thử | Kết quả |
| --- | --- |
| Backend unit, web, RBAC | 243/243 đạt |
| Backend PostgreSQL 16 và Redis | 83/83 đạt, 0 bỏ qua |
| Frontend `npm test` | 136/136 đạt |
| Frontend `npm run lint`, `npm run build` | Đạt |
| Trang `/checkout` trên trình duyệt, API giả lập | Hiển thị đúng phí ship và tổng tiền, trước và sau khi áp voucher |

Số tiền mong đợi trong `CheckoutServiceTest`, `CheckoutServicePostgresTest` và `PaymentPostgresTest` tăng 30.000 ₫ vì các đơn đó dưới 2.000.000 ₫. Chưa kiểm thử với Clerk và cổng VNPay thật.
