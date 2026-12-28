# Quy chuẩn giao diện Soopi Shop

Áp dụng cho trang quản trị và mọi màn hình mới. Mẫu gốc: [AdminDashboard.tsx](../frontend/src/pages/AdminDashboard.tsx) và [AdminOrders.tsx](../frontend/src/pages/AdminOrders.tsx).

## 1. Nút, ô nhập, nút chọn

Chỉ dùng nền trắng hoặc đen. Cần nhấn mạnh thì tô viền và chữ xanh hoặc đỏ, không tô nền màu. Không dùng góc vuông.

| Thành phần | Dùng khi | Class |
|---|---|---|
| Nút trắng | Thao tác phụ: Làm mới, Tìm kiếm, Thử lại, phân trang | `rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50` |
| Nút đen | Thao tác chính: Áp dụng, Lưu, Tạo mới | `rounded-xl border border-zinc-950 bg-zinc-950 px-3.5 py-1.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50` |
| Nút viền xanh | Thao tác xử lý nghiệp vụ: Xác nhận đơn hàng | `rounded-xl border border-blue-600 bg-white px-4 py-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50` |
| Nút viền đỏ | Thao tác hủy, xóa | `rounded-xl border border-red-600 bg-white px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50` |
| Ô nhập | Tìm kiếm, form | `rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-900` |
| Ô chọn | Danh sách lựa chọn ở trang quản trị | Component [Combobox](../frontend/src/components/Combobox.tsx), áp dụng cho mọi trang admin |
| Ô chọn ngày | Mọi chỗ chọn ngày | Component [DatePicker](../frontend/src/components/DatePicker.tsx), không dùng `input type="date"` |
| Nút chọn, chưa chọn | Bộ lọc nhanh, trạng thái | `rounded-full border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-zinc-900` |
| Nút chọn, đang chọn | Như trên | `rounded-full border border-zinc-950 bg-zinc-950 px-3.5 py-1.5 text-xs font-semibold text-white transition` |

- Mỗi nhóm thao tác chỉ có một nút đen.
- Nút và ô nhập trên cùng một hàng phải cao bằng nhau.
- Nút chọn có `aria-pressed`; ô nhập có nhãn hoặc `aria-label`.

## 2. Thẻ nội dung

Nền trắng, viền mảnh, bo góc 16px, không đổ bóng.

| Thành phần | Dùng khi | Class |
|---|---|---|
| Khối nội dung | Bảng, biểu đồ, chi tiết | `rounded-2xl border border-zinc-200/80 bg-white p-5` |
| Thanh bộ lọc | Nhóm nút chọn, khoảng ngày | `rounded-2xl border border-zinc-200/80 bg-white p-3.5` |
| Thẻ trong danh sách | Đơn hàng, sản phẩm | `w-full rounded-2xl border border-zinc-200/80 bg-white p-3.5 text-left transition hover:border-zinc-400` |
| Thẻ đang chọn | Như trên | Thay viền và nền bằng `border-zinc-950 bg-zinc-50 ring-1 ring-zinc-950/10` |

Khoảng cách: 8px giữa các thẻ trong danh sách (`space-y-2`), 16px dưới tiêu đề khối (`mb-4!`).

Bố cục thẻ đơn hàng: mã đơn đậm ở góc trên trái, nhãn trạng thái ở góc trên phải, thông tin phụ `text-xs`, số tiền ở góc dưới phải.

## 3. Nhãn trạng thái

`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium`, màu lấy từ `ORDER_STATUS_BADGE_CLASSES` trong [orders.ts](../frontend/src/lib/orders.ts). Đây là chỗ duy nhất dùng nền màu cho nhãn.

## 4. Chữ và số

- Một font cho toàn trang (Be Vietnam Pro). Không dùng `font-mono` cho số, ngày, giá tiền.
- Giá tiền trong bảng: `whitespace-nowrap text-right text-base tabular-nums text-zinc-800`, không in đậm, không tô màu.
- Số tồn kho: chỉ tô màu chữ, không tô nền. Hết hàng `text-red-700`, sắp hết `text-amber-700`.

## 5. Nội dung

- Chỉ ghi chú khi thật sự cần, và đặt trong icon "!" ([InfoHint](../frontend/src/components/InfoHint.tsx)).
- Không chèn chú thích tiếng Anh vào giao diện tiếng Việt.

## 6. Thông báo nhanh

- Dùng `showToast` ([toast.ts](../frontend/src/lib/toast.ts)) cho kết quả của thao tác (lưu, ẩn/hiện, cập nhật, thêm vào giỏ), hiển thị cố định ở góc trên bên phải qua [ToastViewport](../frontend/src/components/ToastViewport.tsx). Không chèn dải thông báo vào luồng trang.
- Lỗi trong form và hộp thoại, lỗi tải danh sách có nút "Thử lại", và cảnh báo cần đọc vẫn đặt tại chỗ.

## 7. Ô chọn

- Áp dụng component [Combobox](../frontend/src/components/Combobox.tsx) thay cho `<select>` gốc trên mọi trang admin để đồng bộ tông trắng-đen, hỗ trợ lọc không dấu tiếng Việt và điều khiển bàn phím theo mẫu WAI-ARIA.
- Dùng prop `required` khi trường bắt buộc chọn trong form, `searchable` cho danh sách dài (tự động bật khi có hơn 8 lựa chọn), và `size="sm"` cho ô chọn gọn trong bảng.

## 8. Sắp xếp bảng

- Dùng component [SortableHeader](../frontend/src/components/SortableHeader.tsx) cho các cột bảng có thể sắp xếp: `<th scope="col" aria-sort>` chứa `<button type="button">` kế thừa cỡ chữ, độ đậm và kiểu hoa/thường từ tiêu đề bảng, kèm viền focus bàn phím.
- Mũi tên SVG nhỏ: trạng thái chưa sắp xếp dùng hai chiều màu `text-zinc-300`; đang sắp xếp dùng một chiều lên/xuống màu `text-zinc-900`. Cột số căn phải (`align="right"`) đặt mũi tên bên trái nhãn để không làm lệch cột số.
- Vòng bấm chuẩn: hướng mặc định của cột (tên tăng dần; số lượng, giá, sao, ngày giảm dần) → hướng ngược lại → bỏ sắp xếp về mặc định. Cột là thứ tự mặc định của bảng (như cột "Ngày" ở Đánh giá) dùng `allowClear={false}` để chỉ đổi qua lại giữa giảm dần và tăng dần.
