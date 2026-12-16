# N1-33 — So sánh sản phẩm

Tham chiếu: WBS 1.4.3.1 · BF-02 · FR-CAT-04 · API-PROD-03 · SOOPI-API-CON-01.

## API

`GET /api/v1/products/compare`

| Tham số | Ví dụ | Quy tắc |
|---|---|---|
| `ids` | `1,2,3` | Chọn 2–4 sản phẩm khác nhau, cùng danh mục. |
| `productIds` | `1,2,3` | Alias tương thích của `ids`; không truyền đồng thời với `ids`. |

- Sản phẩm bị ẩn hoặc không còn biến thể đang hoạt động trả `404 CATALOG_NOT_FOUND`.
- Sai số lượng hoặc danh sách mã trùng/lỗi định dạng trả `400 CAT_COMPARE_INVALID_COUNT` hoặc `400 VALIDATION_ERROR`.
- Hai sản phẩm thuộc danh mục khác nhau trả `422 CAT_COMPARE_DIFFERENT_CATEGORY`.

## Giao diện

- `/compare` hỗ trợ bảng trực diện desktop/mobile, chọn SKU, lọc điểm khác biệt và xóa sản phẩm khỏi danh sách.
- Danh sách so sánh được lưu trong `localStorage` và đồng bộ giữa các tab.
- Chỉ cho phép 2–4 sản phẩm cùng danh mục.
- Màn hình lỗi cung cấp thử lại, xóa danh sách so sánh và quay lại danh mục.

## Kiểm thử

- Backend kiểm tra số lượng, định dạng, alias, danh mục, 404 và truy vấn chi tiết.
- Frontend kiểm tra store, URL, lọc điểm khác biệt, đổi SKU, xóa sản phẩm, lỗi API và cảnh báo danh mục.

## Nghiệm thu thủ công

1. Chọn 2–4 sản phẩm cùng danh mục rồi mở bảng so sánh.
2. Kiểm tra giá, tồn kho, bảo hành, đánh giá và thông số thay đổi theo SKU.
3. Bật “Chỉ hiện điểm khác biệt” và thử danh mục có tất cả thông số giống nhau.
4. Tải lại/lưu URL `/compare?ids=...`; danh sách phải khôi phục đúng.
5. Nhập URL sai hoặc chọn sản phẩm khác danh mục; thông báo phải rõ và có nút làm mới/xóa danh sách.
