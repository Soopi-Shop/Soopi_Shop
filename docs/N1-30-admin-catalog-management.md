# N1-30 — Quản trị catalog

## Giao diện

- `/admin/categories`: thêm/sửa danh mục, danh mục cha, ẩn/mở lại; liên kết sang khuôn mẫu thông số.
- `/admin/brands`: thêm/sửa thương hiệu, logo HTTPS, ẩn/mở lại.
- `/admin/categories/{categoryId}/attributes`: thêm/sửa/xóa thuộc tính, kiểu TEXT/NUMBER/BOOLEAN, đơn vị, thứ tự và khả năng lọc.
- `/admin/products`: tìm tên/SKU, lọc danh mục/thương hiệu/trạng thái, phân trang; luôn có thể xem bản ghi đã ẩn.
- `/admin/products/new`: tạo sản phẩm, mặc định INACTIVE để hoàn thiện SKU/ảnh/thông số trước khi mở bán.
- `/admin/products/{id}`: chỉnh sửa sản phẩm, SKU, ảnh và thông số. Chọn trạng thái hiển thị/hoạt động rồi lưu để mở lại bản ghi đã ẩn.

Tất cả màn hình và API đều chỉ dành cho ADMIN hoạt động. STAFF/CUSTOMER nhận 403; chưa đăng nhập nhận 401 tại API. Phía giao diện dùng RequireAdmin và khóa cache theo phiên Clerk.

## API

Base: `/api/v1/admin`. Dùng JWT Clerk và envelope `ApiResponse` hiện có.

| Resource | Đọc | Tạo | Cập nhật | Xóa/ẩn |
| --- | --- | --- | --- | --- |
| Danh mục | GET `/categories` | POST `/categories` | PUT `/categories/{id}` | DELETE `/categories/{id}` → `active=false` |
| Thương hiệu | GET `/brands` | POST `/brands` | PUT `/brands/{id}` | DELETE `/brands/{id}` → `active=false` |
| Khuôn thông số | GET `/categories/{categoryId}/attributes` | POST cùng đường dẫn | PUT `.../attributes/{id}` | DELETE `.../attributes/{id}` nếu chưa sử dụng |
| Sản phẩm | GET `/products`, GET `/products/{id}` | POST `/products` | PUT `/products/{id}` | DELETE `/products/{id}` → `status=INACTIVE` |
| SKU | Trong GET chi tiết sản phẩm | POST `/products/{productId}/variants` | PUT `.../variants/{id}` | DELETE `.../variants/{id}` → `active=false` |
| Ảnh | Trong GET chi tiết sản phẩm | PUT `/products/{id}/images` | Thay toàn bộ danh sách | Gửi `{"items":[]}` |
| Tải ảnh | — | POST `/images` (`/api/v1/admin/images`, `multipart/form-data`, 1 part `file` → `data.url`; chỉ ADMIN) | — | — |
| Thông số | Trong GET chi tiết sản phẩm | PUT `/products/{id}/specifications` | Thay toàn bộ danh sách | Gửi `{"items":[]}` |

GET danh sách sản phẩm nhận `query` (tối đa 150 ký tự), `categoryId`, `brandId`, `status`, `page` (từ 0), `size` (1–100, mặc định 20). Bỏ lọc ID bằng cách không truyền hoặc dùng 0. Kết quả gồm `items`, `page`, `size`, `totalElements`, `totalPages`; sắp xếp ngày tạo và ID giảm dần. Tìm kiếm chuỗi con không phân biệt hoa/thường; `%`, `_` là ký tự thường.

GET chi tiết gồm `product`, `variants`, `images`, `specifications`, bao gồm bản ghi INACTIVE/SKU đã ẩn. GET danh mục/thương hiệu cũng bao gồm bản ghi không hoạt động.

## Quy tắc và hợp đồng dữ liệu

- Danh mục: `parentId`, `name`, `slug`, `description`, `active`; chặn cha là chính nó hoặc hậu duệ.
- Thương hiệu: `name`, `slug`, `logoUrl`, `active`; logo không bắt buộc, nếu có dùng HTTPS.
- Thuộc tính: `name`, `code`, `unit`, `dataType`, `filterable`, `displayOrder`. Không đổi kiểu dữ liệu/xóa thuộc tính đang có thông số sản phẩm. Không chuyển thuộc tính sang danh mục khác.
- Sản phẩm: `categoryId`, `brandId`, `name`, `slug`, `description`, `warrantyMonths`, `conditionType` (NEW_FULLBOX/TRAY), `status` (ACTIVE/OUT_OF_STOCK/INACTIVE). Slug chữ thường dạng kebab-case. Sản phẩm hiển thị phải chọn danh mục/thương hiệu đang hoạt động. Muốn đổi danh mục khi đã có thông số: xóa thông số cũ và lưu trước.
- SKU: `sku`, `variantName`, `listPrice`, `salePrice`, `lowStockThreshold`, `active`. Chặn giá âm, giá bán vượt niêm yết, quá 12 chữ số nguyên/2 số thập phân. SKU không được trùng (không phân biệt hoa/thường), kể cả SKU đã ẩn.
- Tồn kho là dữ liệu chỉ đọc trong N1-30. SKU tạo mới có tồn kho 0; cập nhật SKU không ghi `stock_quantity` và không tạo/sửa giao dịch kho. Nhập/điều chỉnh kho thuộc N1-39.
- Danh sách ảnh: `{"items":[{"variantId":null,"imageUrl":"https://example.com/cpu.png","primaryImage":true,"sortOrder":0}]}`. Tối đa 50 ảnh, đúng một ảnh đại diện nếu danh sách không rỗng. Hỗ trợ tải tệp qua `POST /images` hoặc nhập trực tiếp URL HTTPS.
- Tải ảnh (`POST /images`): nhận JPG, PNG, WebP theo nội dung tệp, tối đa 5 MB (đúng 5 MB được nhận). Tải lên chỉ trả `data.url`, phải bấm Lưu mới ghi vào sản phẩm/thương hiệu; vẫn nhập URL thủ công được.
- Cấu hình Cloudinary: dùng các biến môi trường `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
- Ảnh thừa: `public_id` là SHA-256 của nội dung tệp trong thư mục `soopi-shop` nên tải lại cùng ảnh không tạo bản mới. Không tự động xóa ảnh trên Cloudinary; dọn thủ công và phải đối chiếu `product_images.image_url` và `brands.logo_url` trước khi xóa.
- Danh sách thông số: `{"items":[{"variantId":null,"specAttributeId":1,"valueText":"8"}]}`. Tối đa 500 dòng; thuộc tính phải thuộc danh mục sản phẩm. NUMBER lưu thêm `value_number` phục vụ bộ lọc (tối đa 14 chữ số nguyên/4 số thập phân); BOOLEAN chỉ nhận `true` hoặc `false`. Không lặp cùng thuộc tính ở cùng cấp sản phẩm/SKU. Khuôn hiện tại không có cờ bắt buộc, nên không bắt buộc điền mọi thuộc tính.
- `variantId=null` là cấp sản phẩm; nếu có variantId thì SKU phải thuộc đúng sản phẩm, áp dụng cho cả ảnh và thông số.
- Mỗi PUT ảnh/thông số kiểm tra toàn bộ danh sách trước khi thay thế, nằm trong một transaction. Các cập nhật catalog dùng PostgreSQL advisory transaction lock `301030` để tránh tranh chấp giữa thay đổi khuôn, danh mục và dữ liệu sản phẩm.
- DELETE sản phẩm/SKU luôn xóa mềm, kể cả chưa có đơn hàng. Không xóa SKU, đơn hàng, snapshot đơn hàng hay lịch sử kho. Ẩn sản phẩm giữ nguyên cờ hoạt động từng SKU để có thể khôi phục cấu hình sau này.
- Không đổi migration V1/V2 và không cần migration mới.

## Lỗi

| Code | HTTP | Ý nghĩa |
| --- | --- | --- |
| VALIDATION_ERROR | 400 | Body, tham số hoặc quy tắc nghiệp vụ không hợp lệ |
| CATALOG_NOT_FOUND | 404 | Không tìm thấy sản phẩm hoặc tài nguyên liên quan |
| CATALOG_DUPLICATE_SKU | 409 | SKU đã tồn tại |
| CATALOG_DUPLICATE_VALUE | 409 | Vi phạm ràng buộc unique của tên/slug/mã thuộc tính |
| CATALOG_IN_USE | 409 | Dữ liệu đang được sử dụng, không thể xóa/đổi kiểu/đổi danh mục |
| MEDIA_STORAGE_UNAVAILABLE | 503 | Chưa cấu hình Cloudinary hoặc dịch vụ lưu trữ ảnh lỗi |

## Phối hợp task khác

- N1-31/N1-32 dùng chung bảng và kiểu thông số hiện có. API đọc công khai phải lọc sản phẩm INACTIVE, SKU không hoạt động, danh mục/thương hiệu không hoạt động; không sử dụng API Admin làm API công khai.
- N1-34 cần kiểm tra cả trạng thái sản phẩm, SKU và tồn kho khi thêm giỏ/checkout.
- N1-39 giữ trách nhiệm cập nhật tồn kho cùng `inventory_transactions`; không sửa số lượng bằng API CRUD SKU.
- N1-29 nằm trên nhánh/PR riêng, không được đưa vào nhánh N1-30 khi chưa merge vào main.

## Kiểm thử và nghiệm thu

1. Backend: trong `backend`, chạy `./mvnw clean verify` (Windows `.\mvnw.cmd clean verify`, Java 21).
2. Frontend: trong `frontend`, chạy `npm ci`, `npm test`, `npm run lint`, `npm run build`.
3. `CatalogPostgresTest` tự tạo PostgreSQL 16 qua Testcontainers khi Docker sẵn sàng; chạy migration thật, kiểm tra CRUD/mapping, thông số số, xóa mềm có đơn hàng/tồn kho và tạo SKU trùng đồng thời. Local không có Docker thì 4 test này được báo skipped; CI bắt buộc chạy, báo lỗi nếu test bị bỏ qua. Testcontainers 1.21.4 bảo đảm tương thích API Docker mới.
4. Backend test còn lại dùng JWT/database mock hoặc kiểm thử validation độc lập; frontend dùng jsdom. Không thay thế kiểm tra Clerk và trình duyệt thật.
5. Với Admin thực: tạo danh mục → khuôn thông số → thương hiệu → sản phẩm → SKU → ảnh/thông số; sửa và lưu lại từng phần.
6. Nhập giá âm, trùng SKU, thông số NUMBER sai, thuộc tính từ danh mục khác, ảnh từ SKU khác: bị từ chối, dữ liệu cũ được giữ nguyên.
7. Ẩn sản phẩm/SKU có đơn hàng, GET Admin vẫn xem được; mở lại thành công, snapshot và tồn kho không đổi.
8. Dùng Guest/Customer/Staff để gọi GET/POST/PUT/DELETE Admin và mở URL Admin trực tiếp: bị chặn.
9. Kiểm tra desktop/mobile: biểu mẫu xuống dòng, danh sách không tràn ngang, thông báo lỗi và nút xác nhận/huỷ đọc được.
10. Tải ảnh (`POST /api/v1/admin/images` và màn hình sản phẩm/thương hiệu): tải JPG/PNG/WebP hợp lệ (gồm tệp đúng 5 MB) trả `data.url`, chỉ ghi DB sau khi bấm Lưu và vẫn nhập URL được; tệp sai loại (nhận dạng theo nội dung) hoặc quá 5 MB bị từ chối; Guest/Customer/Staff gọi tải ảnh bị chặn (401/403).
