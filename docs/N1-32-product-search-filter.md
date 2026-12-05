# N1-32 — Tìm kiếm, lọc và sắp xếp sản phẩm

Tham chiếu: WBS 1.4.3.1 · BF-02 · FR-CAT-01, FR-CAT-02 · BR-CAT-01 · QM-PERF-01 · API-CAT-01..03, API-PROD-01.

## Phạm vi

- API công khai (Guest dùng được, không cần JWT) để tìm kiếm theo tên/mã SKU, lọc đa tiêu chí, sắp xếp và phân trang phía server.
- API tra cứu phục vụ bộ lọc: danh mục, thương hiệu, thông số lọc theo danh mục (kèm giá trị có sẵn).
- Trang `/products`: ô tìm kiếm, bộ lọc (danh mục, thương hiệu, khoảng giá, còn hàng, thông số), sắp xếp, phân trang, trạng thái rỗng có nút **Xóa bộ lọc**. Toàn bộ bộ lọc nằm trên URL nên chia sẻ/tải lại không mất.
- Ngoài phạm vi: trang chi tiết sản phẩm và `GET /api/v1/products/{slug}` (N1-31), so sánh sản phẩm (N1-33). Thẻ sản phẩm chưa gắn link chi tiết; N1-31 bổ sung khi có route.
- Không cần migration mới: dùng index `pg_trgm` (V2) cho tên/SKU và các index sẵn có của V1.

## API

| Mã | Method & Path | Ghi chú |
| --- | --- | --- |
| API-CAT-01 | `GET /api/v1/categories` | Danh mục đang hoạt động (`parentId` để dựng cây). |
| API-CAT-02 | `GET /api/v1/categories/{id}/spec-attributes` | Thuộc tính `is_filterable` của danh mục và danh mục con (gộp theo mã), kèm `options[{value,label,productCount}]`; giá trị được chuẩn hóa (số theo `value_number`, chữ không phân biệt hoa/thường) trước khi đếm số sản phẩm phân biệt; thuộc tính số có thêm `minValue`/`maxValue`. |
| API-CAT-03 | `GET /api/v1/brands?categoryId=` | Thương hiệu đang hoạt động; khi có `categoryId` chỉ trả thương hiệu có sản phẩm trong danh mục (kèm `productCount`). |
| API-PROD-01 | `GET /api/v1/products` | Xem bảng tham số bên dưới. |

### Tham số `GET /api/v1/products`

| Tham số | Ví dụ | Quy tắc |
| --- | --- | --- |
| `keyword` | `RTX 4070`, `7800x3d` | ≤ 100 ký tự; tìm chuỗi con không phân biệt hoa/thường trong **tên sản phẩm hoặc SKU**; `%`, `_` là ký tự thường. |
| `categoryId` | `1` | Bao gồm cả danh mục con đang hoạt động. |
| `brandIds` | `1,2` | Tối đa 20. |
| `minPrice` / `maxPrice` | `1000000` | Theo `sale_price` của biến thể, ≥ 0, `min ≤ max`. |
| `inStock` | `true` | Chỉ biến thể có `stock_quantity > 0`. |
| `specs[code]` | `specs[socket]=AM5&specs[socket]=LGA1700`, `specs[vram]=8..16` | Bắt buộc có `categoryId`; tối đa 10 thông số, 10 giá trị/thông số, mỗi giá trị ≤ 200 ký tự. **Mỗi lần lặp lại tham số là một giá trị** (dấu phẩy là một phần của giá trị, ví dụ `specs[ports]=USB-C, HDMI`). Nhiều giá trị trong một thông số là **HOẶC**, các thông số khác nhau là **VÀ**. Với danh mục cha, thông số cùng mã của danh mục con (cùng kiểu dữ liệu và đơn vị) cũng được xét. Thông số `NUMBER`: `16`, `8..16`, `8..`, `..16` (so `value_number`); `TEXT`: so khớp chính xác, bỏ khoảng trắng hai đầu, không phân biệt hoa/thường. |
| `sort` | `createdAt,desc` (mặc định), `salePrice,asc`, `salePrice,desc` | |
| `page` / `size` | `0` / `20` | `page ≥ 0`, `1 ≤ size ≤ 100`. |

Response theo API Contract Mục 3.2: `data.items[]` gồm `id, name, slug, categoryId, categoryName, brandId, brandName, conditionType, status, minSalePrice, minListPrice, primaryImageUrl, avgRating, reviewCount, inStock, createdAt`; `meta` ở cấp root gồm `page, size, totalElements, totalPages, sort`. Không có kết quả trả `200` với `items = []`. Tham số sai trả `400 VALIDATION_ERROR`, `error.metadata.field` chỉ ra tham số lỗi.

### Quy tắc hiển thị

- Ẩn sản phẩm `INACTIVE`, sản phẩm thuộc danh mục/thương hiệu bị ẩn, và sản phẩm không còn biến thể `is_active`.
- Sản phẩm `OUT_OF_STOCK` vẫn hiển thị (gắn nhãn *Hết hàng*), trừ khi lọc `inStock=true`.
- Giá, tồn kho, SKU và thông số được xét **trên cùng một biến thể**: ví dụ "RAM 32GB còn hàng" không khớp nếu chỉ bản 16GB còn hàng. `minSalePrice`/`inStock` chỉ tính trên các biến thể thỏa mãn bộ lọc, nên giá hiển thị luôn nằm trong khoảng giá đã chọn; `minListPrice` (giá gạch) lấy từ chính SKU có giá bán thấp nhất đó.
- Thông số có thể khai báo ở cấp sản phẩm (`variant_id IS NULL`) hoặc cấp biến thể; cả hai đều được lọc.

## Kiểm thử tự động

- Backend (`./mvnw verify`, Java 21):
  - `ProductSearchCriteriaTest`: phân tích và validate mọi tham số, cú pháp `specs`, escape ký tự `LIKE`.
  - `ProductSearchControllerTest`: Guest truy cập được, `meta` ở root, lỗi `400` có `field`, token hỏng vẫn trả `401`, ghi vẫn được bảo vệ.
  - `ProductSearchPostgresTest` (Testcontainers, PostgreSQL 16 + Flyway thật): hiển thị/ẩn, từ khóa tên/SKU, danh mục con, thương hiệu, giá + tồn kho + thông số trên cùng biến thể, sắp xếp, phân trang, facet; **QM-PERF-01**: 5.000 sản phẩm × 2 SKU với đủ bộ lọc, trung vị dưới 100 ms trên máy dev (ngưỡng 500 ms).
- Frontend (`npm test`): chuyển đổi URL ↔ bộ lọc, bỏ qua giá trị URL sai, tham số gửi API, render kết quả/giá/tồn kho, trạng thái rỗng + *Xóa bộ lọc*, bộ lọc theo danh mục, phân trang và trang vượt quá giới hạn.

## Nghiệm thu thủ công

1. Mở `/products` khi chưa đăng nhập: thấy danh sách, tổng số sản phẩm và phân trang.
2. Tìm `7800x3d` và tìm theo một mã SKU: đều ra đúng sản phẩm.
3. Chọn danh mục CPU → chọn `Socket = AM5` → sắp xếp *Giá tăng dần*: chỉ còn CPU AM5, giá tăng dần; tải lại trang vẫn giữ bộ lọc.
4. Chọn RAM, lọc dung lượng 32 và *Chỉ hiện sản phẩm còn hàng*: sản phẩm chỉ còn bản 16GB không được hiện.
5. Nhập từ khóa không tồn tại: hiện thông báo rõ ràng và nút **Xóa bộ lọc**; bấm nút thì quay về toàn bộ danh sách.
6. Kiểm tra trên mobile: nút *Bộ lọc* mở/đóng bảng lọc, lưới sản phẩm 1 cột.
