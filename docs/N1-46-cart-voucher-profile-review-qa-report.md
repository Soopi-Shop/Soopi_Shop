# N1-46 — Báo cáo Kiểm thử Giỏ hàng, Voucher, Hồ sơ & Đánh giá Sản phẩm

Tham chiếu: `Schedule A23 (M7) | WBS 1.5.2.1 | BF-01, BF-03, BF-05 | BR-CART-01, BR-CART-02, BR-REV-01`.

---

## 1. Phạm vi kiểm thử

Thực thi kiểm thử chức năng, kiểm thử biên (Boundary Test), kiểm tra công thức tính tiền ở Backend và rà soát lỗi trên 4 phân hệ:
- **Giỏ hàng (`N1-34`, `BF-03`, `BR-CART-01`):** Lấy giỏ hàng, thêm/sửa/xóa sản phẩm, đồng bộ giỏ tạm Guest idempotent theo `syncId`, báo giá giỏ tạm (`POST /api/v1/cart/quote`), kiểm tra giới hạn 50 loại sản phẩm (`MAX_CART_ITEMS`), chặn vượt tồn kho (`CART_EXCEEDS_STOCK`) và bảo đảm toàn bộ đơn giá/chiết khấu/tạm tính được tính ở Backend.
- **Voucher (`N1-35`, `BF-03`, `BR-CART-02`):** Kiểm chứng đầy đủ 5 điều kiện áp dụng mã giảm giá (tồn tại & `active`, thời gian hiệu lực `startAt <= now <= endAt`, lượt dùng hệ thống & lượt dùng mỗi khách, giá trị đơn tối thiểu, phạm vi danh mục kể cả danh mục con), kiểm thử biên giá trị và bảo đảm `finalTotal >= 0`.
- **Hồ sơ khách hàng & Sổ địa chỉ (`N1-36`, `BF-01`):** Cập nhật `fullName` / `phone` (`PATCH /api/v1/users/me`), CRUD sổ địa chỉ (`/api/v1/users/me/addresses`), giới hạn 20 địa chỉ (`MAX_ADDRESSES_PER_USER`), quy tắc tự động gán/giữ địa chỉ mặc định, chuẩn hóa SĐT Việt Nam và cô lập dữ liệu theo `clerkUserId`.
- **Đánh giá sản phẩm & Kiểm duyệt Admin (`N1-37`, `BF-05`, `BR-REV-01`):** Kiểm tra điều kiện chỉ tài khoản có đơn `COMPLETED` chứa sản phẩm mới được đánh giá (`REV_NOT_VERIFIED_PURCHASE`), chống đánh giá trùng (`REV_ALREADY_REVIEWED`), kiểm thử biên điểm sao `1..5` và độ dài nhận xét `<= 2000`, và kiểm duyệt ẩn/hiện review phía Admin (`PATCH /api/v1/admin/reviews/{id}/visibility`) kèm tính lại `avg_rating` / `review_count`.

---

## 2. Kết quả chạy bộ kiểm thử tự động

### 2.1. Backend (`./mvnw -B verify` — JDK 21)
- Tổng số test thực thi: **232/232 Unit & `@WebMvcTest` pass (0 failures, 0 errors)**.
- Lưu ý môi trường local: **71 test tích hợp Testcontainers** (`*PostgresTest`, `CheckoutIdempotencyRedisTest`) bị skip do Docker Desktop daemon trên máy local chưa bật; các suite này (bao gồm `CartPostgresTest`, `VoucherPostgresTest`, `UserProfilePostgresTest`, `UserAccountPostgresTest`, `ReviewPostgresTest`) đều được kiểm tra bắt buộc trên GitHub Actions CI (`ubuntu-latest`) với điều kiện `tests > 0` và `skipped == 0`.

| Suite | Nhóm chức năng | Kết quả |
| :--- | :--- | :--- |
| `CartControllerTest`, `CartServiceTest` | API, RBAC, đồng bộ giỏ tạm, biên số lượng/tồn kho/tràn số nguyên/`MAX_CART_ITEMS` & công thức tính tiền (`N1-34`) | Pass 100% |
| `VoucherControllerTest`, `AdminVoucherControllerTest`, `VoucherServiceTest` | 5 điều kiện áp dụng voucher, kiểm thử biên thời gian/lượt/ngưỡng ship/làm tròn `HALF_UP` & `finalTotal >= 0` (`N1-35`) | Pass 100% |
| `UserProfileControllerTest`, `UserProfileServiceTest` | Hồ sơ cá nhân, sổ địa chỉ, biên độ dài trường/SĐT, mặc định & RBAC (`N1-36`) | Pass 100% |
| `ReviewControllerTest`, `ReviewServiceTest` | Verified purchase (`COMPLETED`), biên rating `1..5`/comment `2000` & kiểm duyệt Admin (`N1-37`) | Pass 100% |

### 2.2. Frontend (`npm run lint`, `npm test`, `npm run build`)
- `oxlint`: **0 warnings, 0 errors** (74 files).
- `node --test tests/*.test.mjs`: **129/129 pass** (bao gồm `cart.test.mjs`, `vouchers.test.mjs`, `account-profile.test.mjs`, `review.test.mjs`, `checkout.test.mjs`).
- `tsc -b && vite build`: **Build thành công** (`dist/`).

---

## 3. Kiểm chứng Công thức Tính tiền Backend & Boundary Test

| Hạng mục kiểm thử | Giá trị biên / Công thức đã xác minh | Kết quả |
| :--- | :--- | :--- |
| Công thức giỏ hàng (`BR-CART-01`) | `lineListTotal = listPrice * qty`; `lineSubtotal = salePrice * qty`; `lineDiscount = max(0, lineListTotal - lineSubtotal)` (ngăn chiết khấu âm khi `salePrice > listPrice`); `subtotalAmount = sum(lineSubtotal)` | Đạt |
| Biên số lượng & tồn kho Giỏ hàng | `qty <= 0` (`0`, `-1`) bị chặn `VALIDATION_ERROR`; `existing + add == stock` hợp lệ; `qty == stock + 1` trả `CART_EXCEEDS_STOCK`; thêm vào dòng đã có khi giỏ đạt `MAX_CART_ITEMS = 50` vẫn hợp lệ | Đạt |
| 5 tiêu chí & biên Voucher (`BR-CART-02`) | `now == startAt`, `now == endAt` hợp lệ; `now == endAt + 1s` -> `VOUCHER_EXPIRED`; `usedCount == usageLimit - 1` & `userUsedCount == perUserLimit - 1` hợp lệ; `subtotal == minOrderValue` hợp lệ; `minOrderValue - 0.01` -> `VOUCHER_MIN_ORDER_NOT_MET` | Đạt |
| Không âm tổng tiền & ngưỡng ship | `PERCENT` 100% hoặc `FIXED > eligibleSubtotal` được kẹp tối đa bằng `eligibleSubtotal` -> `finalTotal >= 0`; `subtotal == 2_000_000` (`shippingFee = 0`), `subtotal == 1_999_999` (`shippingFee = 30_000`) | Đạt |
| Biên Hồ sơ & Sổ địa chỉ (`N1-36`) | `fullName` max `150`/`151`, `streetAddress` max `255`/`256`, SĐT VN hợp lệ (`0[35789]xxxxxxxx` / `+84...`) vs sai (`028...`, 9/11 số), địa chỉ thứ 20 hợp lệ / thứ 21 chặn `USER_ADDRESS_LIMIT_EXCEEDED`, bỏ `isDefault` trên địa chỉ duy nhất vẫn giữ mặc định | Đạt |
| Biên Đánh giá & Kiểm duyệt (`BR-REV-01`) | `rating` biên `0` (chặn), `1` & `5` (đạt), `6` (chặn); `comment` biên `2000` (đạt), `2001` (chặn); Admin ẩn/hiện review luôn khóa dòng sản phẩm và gọi `recalculateProductRating` | Đạt |

---

## 4. Defect Log & Khắc phục trong đợt kiểm thử `N1-46`

| Mã lỗi | Mức độ | Mô tả vấn đề phát hiện | Nguyên nhân | Cách khắc phục & Trạng thái |
| :--- | :--- | :--- | :--- | :--- |
| `DEF-CART-02` | Low | `CartService.customer()` chỉ kiểm tra `role == CUSTOMER`, chưa kiểm tra phòng thủ `status == LOCKED` ở tầng Service như `UserProfileService` và `ReviewService`. | Dựa hoàn toàn vào lớp filter JWT. | **Đã sửa & retest:** Bổ sung kiểm tra `user.getStatus() == User.Status.LOCKED` trả về `AUTH_ACCOUNT_LOCKED` trong `CartService.java` và bổ sung test `lockedCustomerIsBlockedFromCartOperations` trong `CartServiceTest.java`. |
| `DEF-VCH-01` | Low | `VoucherService.list()` gọi `query.length()` và `query.strip()` trực tiếp khi `query == null` có thể gây `NullPointerException` nếu gọi từ nội bộ; `VoucherService.apply()` chưa kẹp tường minh `.max(BigDecimal.ZERO)` cho hiệu `subtotal - discount`. | Giả định `query` luôn khác `null` từ controller và tin vào dữ liệu DB không âm. | **Đã sửa & retest:** Chuẩn hóa `query == null ? "" : query.strip()`, kẹp `subtotal.subtract(discount).max(BigDecimal.ZERO)` trong `VoucherService.java`, và bổ sung test `listHandlesNullQuerySafely` cùng test biên làm tròn `HALF_UP` trong `VoucherServiceTest.java`. |
| `DEF-REV-01` | Medium | Trên trang `/admin/reviews`, khi Admin đang lọc (`Đang hiển thị` / `Đã ẩn`) ở trang > 1 và thao tác ẩn/hiện làm tổng số trang co lại nhỏ hơn trang hiện tại, giao diện kẹt ở trạng thái rỗng và mất thanh phân trang. | Thiếu cơ chế lùi `filters.page` về `lastPage` khi `filters.page > lastPage`. | **Đã sửa & retest:** Bổ sung tự động lùi `filters.page` về `lastPage` trong `frontend/src/pages/AdminReviews.tsx` (tương đồng `AdminVouchers`/`AdminOrders`) và thêm test hồi quy trong `frontend/tests/review.test.mjs`. |
| `DEF-CART-03` | Medium | `Cart.tsx` truyền `voucherCode` qua router state khi bấm "Tiến hành đặt hàng", nhưng trang `/checkout` không đọc `location.state?.voucherCode` nên ô nhập mã ở Checkout bị trống. | `Checkout.tsx` được phát triển song song với tích hợp voucher ở `Cart.tsx`. | **Đã sửa & retest:** Cập nhật `frontend/src/pages/Checkout.tsx` đọc `useLocation().state?.voucherCode`, tự động gọi `preview.mutate(initialVoucherCode)` một lần sau khi `checkout-context` tải xong, suy ra `pricePreview` trực tiếp từ `preview.data` để tránh race condition khi sửa mã đang in-flight, và bổ sung test xác minh trong `frontend/tests/checkout.test.mjs`. |
| `DEF-TEST-01` | Low | `UserAccountPostgresTest` và `VoucherPostgresTest` thiếu `disabledWithoutDocker = true` trên `@Testcontainers` (khác với 10 `*PostgresTest` còn lại), gây lỗi khi chạy `./mvnw -B verify` trên máy chưa bật Docker. | Khai báo `@Testcontainers` mặc định. | **Đã sửa & retest:** Bổ sung `@Testcontainers(disabledWithoutDocker = true)` cho 2 file trên và thêm `ReviewPostgresTest`, `UserAccountPostgresTest` vào danh sách bắt buộc `skipped == 0` của `.github/workflows/ci.yml`. |
| `NOTE-INT-01` | Medium (Ghi nhận cho `N1-47`) | Trong `CheckoutService` (`N1-38`), hàm kiểm tra voucher đang đối chiếu `applicableCategoryId` trực tiếp (`line.categoryId() == voucher.applicableCategoryId()`) và kiểm tra `minOrderValue` trên `eligibleSubtotal`, khác với `VoucherService.apply` (`N1-35` dùng `activeCategoryTree` và `subtotal` toàn giỏ). | `N1-35` và `N1-38` phát triển trên các nhánh riêng. | **Đã ghi nhận:** Chuyển sang phạm vi kiểm thử tích hợp end-to-end `N1-47` (Checkout & Đơn hàng) để thống nhất quy tắc giữa Giỏ hàng và Checkout. |

---

## 5. Kết luận
- Các phân hệ **Giỏ hàng (`N1-34`)**, **Voucher (`N1-35`)**, **Hồ sơ & Sổ địa chỉ (`N1-36`)** và **Đánh giá sản phẩm (`N1-37`)** đạt 100% các test case chức năng, kiểm thử biên và công thức tính tiền ở Backend.
- Không còn lỗi Blocker/Critical; các lỗi phát hiện đều đã được sửa và retest pass hoàn toàn trên bộ kiểm thử tự động.
