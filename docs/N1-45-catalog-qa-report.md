# N1-45 — Báo cáo Kiểm thử Catalog và Sửa lỗi

Tham chiếu: `EPIC 5 — Kiểm thử và đảm bảo chất lượng | WBS 1.5.2 | Bao phủ N1-30, N1-31, N1-32`.

---

## 1. Phạm vi kiểm thử

Kiểm thử toàn diện phân hệ Catalog đã merge trên `main`:
- **N1-30 (Quản trị Catalog — Admin):** CRUD Category, Brand, Category Spec Attributes, Product, Variant (SKU), Images, Specifications, RBAC `ADMIN`, chống trùng SKU/slug và bảo vệ ràng buộc toàn vẹn (`CATALOG_IN_USE`).
- **N1-31 (Danh sách & Chi tiết sản phẩm):** Trang `/products/:idOrSlug`, gallery ảnh theo biến thể, chọn SKU, hiển thị giá/khuyến mãi/tồn kho, bảng thông số kỹ thuật, danh sách đánh giá công khai.
- **N1-32 (Tìm kiếm, lọc & sắp xếp):** `GET /api/v1/products`, lọc từ khóa (`ILIKE` / `pg_trgm`), danh mục cha/con, thương hiệu, khoảng giá, còn hàng, thông số kỹ thuật (TEXT/NUMBER/BOOLEAN), sắp xếp, phân trang và đồng bộ URL.

---

## 2. Kết quả chạy bộ kiểm thử tự động Catalog

### 2.1. Backend (`./mvnw -B verify` — JDK 21 + PostgreSQL 16 Testcontainers)
| Suite | Nhóm chức năng | Kết quả |
| :--- | :--- | :--- |
| `AdminCatalogControllerTest` | RBAC & API quản trị catalog (`N1-30`) | Pass 100% |
| `CatalogServiceTest` | Validation & nghiệp vụ catalog (`N1-30`) | Pass 100% |
| `CatalogJdbcBindingTest` | Binding kiểu dữ liệu JDBC/PostgreSQL (`N1-30`) | Pass 100% |
| `CatalogPostgresTest` | Tích hợp PostgreSQL 16 + Flyway (`N1-30`) | Pass 100% |
| `ProductSearchControllerTest` | Public API catalog, chi tiết SP & reviews (`N1-31`, `N1-32`) | Pass 100% |
| `ProductSearchCriteriaTest` | Parse & validate tiêu chí lọc/sắp xếp (`N1-32`) | Pass 100% |
| `ProductSearchPostgresTest` | Truy vấn tìm kiếm, facet spec & chi tiết SP trên PostgreSQL 16 (`N1-31`, `N1-32`) | Pass 100% |

### 2.2. Frontend (`npm run lint`, `npm test`, `npm run build`)
| Suite | Nhóm chức năng | Kết quả |
| :--- | :--- | :--- |
| `frontend/tests/catalog.test.mjs` | Giao diện quản trị Catalog (`N1-30`) | Pass 100% |
| `frontend/tests/product-search.test.mjs` | Tìm kiếm, lọc đa tiêu chí, phân trang & URL sync (`N1-32`) | Pass 100% |
| `frontend/tests/product-detail.test.mjs` | Trang chi tiết sản phẩm, chọn SKU & thêm vào giỏ (`N1-31`, tích hợp `N1-34`) | Pass 100% |

---

## 3. Defect Log & Khắc phục trong đợt kiểm thử `N1-45`

| Mã lỗi | Mức độ | Mô tả vấn đề phát hiện | Nguyên nhân | Cách khắc phục & Trạng thái |
| :--- | :--- | :--- | :--- | :--- |
| `DEF-CAT-01` | Medium | Trang chi tiết sản phẩm (`/products/:idOrSlug`) chưa có nút **Thêm vào giỏ** cho biến thể SKU đang chọn (theo luồng `BF-02 → BF-03` và tiêu chí liên kết `N1-31`/`N1-34`). | `N1-31` merge trước `N1-34` nên chưa gắn `AddToCartButton`. | **Đã sửa:** Tích hợp `AddToCartButton` (chế độ `variantId` trực tiếp theo SKU đang chọn, tự khóa khi hết hàng hoặc SKU không active) vào `frontend/src/pages/ProductDetail.tsx` và bổ sung test trong `frontend/tests/product-detail.test.mjs`. |
| `DEF-CART-01` | Medium | Trang giỏ hàng (`/cart`) chưa gắn ô áp dụng mã giảm giá `VoucherApplyBox` (theo đặc tả tích hợp `N1-34`/`N1-35`). | `N1-34` và `N1-35` phát triển song song trên 2 nhánh riêng. | **Đã sửa:** Tích hợp `VoucherApplyBox` vào `frontend/src/pages/Cart.tsx`, tự hủy báo giá cũ khi nội dung/giá giỏ hàng thay đổi (`cartSignature` key), hiển thị giảm giá voucher + phí ship + tổng thanh toán tạm tính và truyền `voucherCode` qua router state tới `/checkout`; bổ sung test trong `frontend/tests/cart.test.mjs`. |

---

## 4. Kết luận
- Phân hệ Catalog (`N1-30`, `N1-31`, `N1-32`) không còn lỗi Blocker/Critical; các điểm nối luồng liên phân hệ với Giỏ hàng (`N1-34`) và Voucher (`N1-35`) đã được hoàn thiện và phủ kiểm thử tự động.
