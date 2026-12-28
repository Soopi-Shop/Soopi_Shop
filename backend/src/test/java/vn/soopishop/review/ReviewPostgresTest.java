package vn.soopishop.review;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.product.ProductSearchRepository;
import vn.soopishop.review.ReviewDtos.AdminReviewItem;
import vn.soopishop.review.ReviewDtos.CreateReviewRequest;
import vn.soopishop.review.ReviewDtos.ReviewEligibilityResponse;
import vn.soopishop.review.ReviewDtos.ReviewResponse;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Runs real N1-37 Review SQL against PostgreSQL 16 + Flyway (verifies BR-REV-01, duplicate prevention, and rating sync). */
@Testcontainers(disabledWithoutDocker = true)
class ReviewPostgresTest {

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;

    JdbcTemplate jdbc;
    JdbcClient client;
    ReviewService service;
    ProductSearchRepository searchRepo;

    long cust1Id, cust2Id, adminId;
    long cpuProdId, gpuProdId;
    long cpuSkuId, gpuSkuId;

    @BeforeAll
    static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }

    @BeforeEach
    void seed() {
        jdbc = new JdbcTemplate(source);
        jdbc.execute("TRUNCATE users, categories, brands RESTART IDENTITY CASCADE");
        client = JdbcClient.create(source);

        cust1Id = insertUser("clerk_c1", "Nguyễn Văn An", "an@soopi.vn", "CUSTOMER");
        cust2Id = insertUser("clerk_c2", "Trần Thị Bình", "binh@soopi.vn", "CUSTOMER");
        adminId = insertUser("clerk_admin", "Admin Soopi", "admin@soopi.vn", "ADMIN");

        UserAccountService accounts = mock(UserAccountService.class);
        when(accounts.loadOrProvision("clerk_c1")).thenReturn(user(cust1Id, "Nguyễn Văn An", User.Role.CUSTOMER));
        when(accounts.loadOrProvision("clerk_c2")).thenReturn(user(cust2Id, "Trần Thị Bình", User.Role.CUSTOMER));
        when(accounts.loadOrProvision("clerk_admin")).thenReturn(user(adminId, "Admin Soopi", User.Role.ADMIN));

        DataSourceTransactionManager txManager = new DataSourceTransactionManager(source);
        ProxyFactory factory = new ProxyFactory(new ReviewService(new ReviewRepository(client), accounts));
        factory.addAdvice(new TransactionInterceptor(txManager, new AnnotationTransactionAttributeSource()));
        service = (ReviewService) factory.getProxy();
        searchRepo = new ProductSearchRepository(client);

        long catId = jdbc.queryForObject("INSERT INTO categories(name, slug, is_active) VALUES ('CPU', 'cpu', TRUE) RETURNING id", Long.class);
        long brandId = jdbc.queryForObject("INSERT INTO brands(name, slug, is_active) VALUES ('AMD', 'amd', TRUE) RETURNING id", Long.class);

        cpuProdId = jdbc.queryForObject(
                "INSERT INTO products(category_id, brand_id, name, slug, status) VALUES (?, ?, 'AMD Ryzen 7 7800X3D', 'ryzen-7800x3d', 'ACTIVE') RETURNING id",
                Long.class, catId, brandId);
        gpuProdId = jdbc.queryForObject(
                "INSERT INTO products(category_id, brand_id, name, slug, status) VALUES (?, ?, 'RTX 4070 Super', 'rtx-4070-super', 'ACTIVE') RETURNING id",
                Long.class, catId, brandId);

        cpuSkuId = jdbc.queryForObject(
                "INSERT INTO product_variants(product_id, sku, variant_name, list_price, sale_price, stock_quantity) VALUES (?, 'AMD-7800X3D', 'Box', 10000000, 9500000, 10) RETURNING id",
                Long.class, cpuProdId);
        gpuSkuId = jdbc.queryForObject(
                "INSERT INTO product_variants(product_id, sku, variant_name, list_price, sale_price, stock_quantity) VALUES (?, 'RTX-4070S', '12GB', 17000000, 16500000, 5) RETURNING id",
                Long.class, gpuProdId);
    }

    @Test
    void enforcesVerifiedPurchaseAndPreventsDuplicatePerOrder() {
        long pendingOrder = insertOrder(cust1Id, "SOOPI-PENDING-1", "PENDING", cpuProdId, cpuSkuId);
        long otherUserOrder = insertOrder(cust2Id, "SOOPI-OTHER-1", "COMPLETED", cpuProdId, cpuSkuId);
        long otherProdOrder = insertOrder(cust1Id, "SOOPI-GPU-1", "COMPLETED", gpuProdId, gpuSkuId);
        long validOrder1 = insertOrder(cust1Id, "SOOPI-OK-1", "COMPLETED", cpuProdId, cpuSkuId);
        long validOrder2 = insertOrder(cust1Id, "SOOPI-OK-2", "COMPLETED", cpuProdId, cpuSkuId);

        assertEquals(ErrorCode.REV_NOT_VERIFIED_PURCHASE, assertThrows(BusinessException.class,
                () -> service.createReview("clerk_c1", cpuProdId, new CreateReviewRequest(pendingOrder, 5, "Chưa xong"))).code());
        assertEquals(ErrorCode.REV_NOT_VERIFIED_PURCHASE, assertThrows(BusinessException.class,
                () -> service.createReview("clerk_c1", cpuProdId, new CreateReviewRequest(otherUserOrder, 5, "Đơn người khác"))).code());
        assertEquals(ErrorCode.REV_NOT_VERIFIED_PURCHASE, assertThrows(BusinessException.class,
                () -> service.createReview("clerk_c1", cpuProdId, new CreateReviewRequest(otherProdOrder, 5, "Đơn sản phẩm khác"))).code());

        ReviewEligibilityResponse before = service.eligibility("clerk_c1", cpuProdId);
        assertTrue(before.canReview());
        assertFalse(before.alreadyReviewedAll());
        assertEquals(2, before.eligibleOrders().size());

        ReviewResponse first = service.createReview("clerk_c1", cpuProdId, new CreateReviewRequest(validOrder1, 5, "Rất hài lòng"));
        assertEquals(new BigDecimal("5.00"), first.productAvgRating());
        assertEquals(1, first.productReviewCount());

        // Duplicate on same order is blocked
        assertEquals(ErrorCode.REV_ALREADY_REVIEWED, assertThrows(BusinessException.class,
                () -> service.createReview("clerk_c1", cpuProdId, new CreateReviewRequest(validOrder1, 4, "Trùng"))).code());

        // Second completed order is allowed and recalculates average accurately: (5 + 4) / 2 = 4.50
        ReviewResponse second = service.createReview("clerk_c1", cpuProdId, new CreateReviewRequest(validOrder2, 4, "Mua lần 2 vẫn ngon"));
        assertEquals(new BigDecimal("4.50"), second.productAvgRating());
        assertEquals(2, second.productReviewCount());

        ReviewEligibilityResponse after = service.eligibility("clerk_c1", cpuProdId);
        assertFalse(after.canReview());
        assertTrue(after.alreadyReviewedAll());
        assertTrue(after.eligibleOrders().isEmpty());
    }

    @Test
    void adminVisibilityModerationUpdatesProductRatingAndPublicList() {
        long order1 = insertOrder(cust1Id, "SOOPI-M-1", "COMPLETED", cpuProdId, cpuSkuId);
        long order2 = insertOrder(cust2Id, "SOOPI-M-2", "COMPLETED", cpuProdId, cpuSkuId);

        ReviewResponse r1 = service.createReview("clerk_c1", cpuProdId, new CreateReviewRequest(order1, 5, "Đáng tiền"));
        ReviewResponse r2 = service.createReview("clerk_c2", cpuProdId, new CreateReviewRequest(order2, 1, "Spam nội dung vi phạm"));

        assertEquals(new BigDecimal("3.00"), r2.productAvgRating());
        assertEquals(2, r2.productReviewCount());
        assertEquals(2, searchRepo.findProductReviews(cpuProdId, 0, 10).totalElements());

        // Admin hides the 1-star spam review -> avg becomes 5.00, count becomes 1
        AdminReviewItem hidden = service.updateVisibility("clerk_admin", r2.id(), false);
        assertFalse(hidden.isVisible());
        assertEquals(new BigDecimal("5.00"), hidden.productAvgRating());
        assertEquals(1, hidden.productReviewCount());
        assertEquals(1, searchRepo.findProductReviews(cpuProdId, 0, 10).totalElements());

        // Admin filters work cleanly
        var hiddenList = service.listAdminReviews("clerk_admin", false, 1, cpuProdId, "Spam", null, null, null, 0, 20);
        assertEquals(1, hiddenList.meta().totalElements());
        assertEquals(r2.id(), hiddenList.data().items().get(0).id());

        // Admin restores visibility -> avg returns to 3.00, count returns to 2
        AdminReviewItem restored = service.updateVisibility("clerk_admin", r2.id(), true);
        assertTrue(restored.isVisible());
        assertEquals(new BigDecimal("3.00"), restored.productAvgRating());
        assertEquals(2, restored.productReviewCount());
        assertEquals(2, searchRepo.findProductReviews(cpuProdId, 0, 10).totalElements());

        // Hiding both reviews resets avg_rating to 0.00 and review_count to 0
        service.updateVisibility("clerk_admin", r1.id(), false);
        AdminReviewItem allHidden = service.updateVisibility("clerk_admin", r2.id(), false);
        assertEquals(new BigDecimal("0.00"), allHidden.productAvgRating());
        assertEquals(0, allHidden.productReviewCount());
    }

    @Test
    void adminListFiltersByVietnamDateRangeAndSortsByRatingAndCreatedAt() {
        long o1 = insertOrder(cust1Id, "SOOPI-DT-1", "COMPLETED", cpuProdId, cpuSkuId);
        long o2 = insertOrder(cust1Id, "SOOPI-DT-2", "COMPLETED", cpuProdId, cpuSkuId);
        long o3 = insertOrder(cust2Id, "SOOPI-DT-3", "COMPLETED", cpuProdId, cpuSkuId);
        long o4 = insertOrder(cust2Id, "SOOPI-DT-4", "COMPLETED", cpuProdId, cpuSkuId);

        long rBefore = service.createReview("clerk_c1", cpuProdId, new CreateReviewRequest(o1, 5, "Trước nửa đêm")).id();
        long rStart = service.createReview("clerk_c1", cpuProdId, new CreateReviewRequest(o2, 3, "Đầu ngày 10/12")).id();
        long rEnd = service.createReview("clerk_c2", cpuProdId, new CreateReviewRequest(o3, 5, "Cuối ngày 10/12")).id();
        long rAfter = service.createReview("clerk_c2", cpuProdId, new CreateReviewRequest(o4, 3, "Đầu ngày 11/12")).id();

        // Asia/Ho_Chi_Minh is UTC+7: 2026-12-10 covers [2026-12-09T17:00:00Z, 2026-12-10T17:00:00Z)
        jdbc.update("UPDATE reviews SET created_at = '2026-12-09T16:59:59Z'::timestamptz WHERE id = ?", rBefore);
        jdbc.update("UPDATE reviews SET created_at = '2026-12-09T17:00:00Z'::timestamptz WHERE id = ?", rStart);
        jdbc.update("UPDATE reviews SET created_at = '2026-12-10T16:59:59Z'::timestamptz WHERE id = ?", rEnd);
        jdbc.update("UPDATE reviews SET created_at = '2026-12-10T17:00:00Z'::timestamptz WHERE id = ?", rAfter);

        var singleDay = service.listAdminReviews(
                "clerk_admin", null, null, null, null,
                LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 10), null, 0, 20);
        assertEquals(List.of(rEnd, rStart), singleDay.data().items().stream().map(AdminReviewItem::id).toList());
        assertEquals("createdAt,desc", singleDay.meta().sort());

        var ratingDesc = service.listAdminReviews(
                "clerk_admin", null, null, null, null, null, null, "rating,desc", 0, 20);
        assertEquals(List.of(rEnd, rBefore, rAfter, rStart),
                ratingDesc.data().items().stream().map(AdminReviewItem::id).toList());
        assertEquals("rating,desc", ratingDesc.meta().sort());

        var ratingAsc = service.listAdminReviews(
                "clerk_admin", null, null, null, null, null, null, "rating,asc", 0, 20);
        assertEquals(List.of(rAfter, rStart, rEnd, rBefore),
                ratingAsc.data().items().stream().map(AdminReviewItem::id).toList());
        assertEquals("rating,asc", ratingAsc.meta().sort());

        var oldestFirst = service.listAdminReviews(
                "clerk_admin", null, null, null, null, null, null, "createdAt,asc", 0, 20);
        assertEquals(List.of(rBefore, rStart, rEnd, rAfter),
                oldestFirst.data().items().stream().map(AdminReviewItem::id).toList());
        assertEquals("createdAt,asc", oldestFirst.meta().sort());

        assertEquals(ErrorCode.VALIDATION_ERROR, assertThrows(BusinessException.class,
                () -> service.listAdminReviews("clerk_admin", null, null, null, null,
                        LocalDate.of(2026, 12, 11), LocalDate.of(2026, 12, 10), null, 0, 20)).code());
        assertEquals(ErrorCode.VALIDATION_ERROR, assertThrows(BusinessException.class,
                () -> service.listAdminReviews("clerk_admin", null, null, null, null,
                        null, null, "bad,desc", 0, 20)).code());
    }

    private long insertUser(String clerkId, String fullName, String email, String role) {
        return jdbc.queryForObject(
                "INSERT INTO users(clerk_user_id, full_name, email, role, status) VALUES (?, ?, ?, ?, 'ACTIVE') RETURNING id",
                Long.class, clerkId, fullName, email, role);
    }

    private long insertOrder(long userId, String code, String status, long productId, long variantId) {
        long orderId = jdbc.queryForObject("""
                INSERT INTO orders(order_code, user_id, status, payment_method, payment_status,
                                   recipient_name, recipient_phone, shipping_address,
                                   subtotal_amount, voucher_discount, shipping_fee, final_total)
                VALUES (?, ?, ?, 'COD', 'PAID', 'Tester', '0900000000', 'TP.HCM', 9500000, 0, 0, 9500000)
                RETURNING id
                """, Long.class, code, userId, status);
        jdbc.update("""
                INSERT INTO order_items(order_id, product_id, variant_id, product_name_snapshot, variant_name_snapshot,
                                        sku_snapshot, list_price_snapshot, unit_price_snapshot, quantity, line_subtotal)
                VALUES (?, ?, ?, 'Prod', 'Var', 'SKU', 10000000, 9500000, 1, 9500000)
                """, orderId, productId, variantId);
        return orderId;
    }

    private static User user(long id, String name, User.Role role) {
        User u = new User();
        u.setId(id);
        u.setFullName(name);
        u.setRole(role);
        u.setStatus(User.Status.ACTIVE);
        return u;
    }
}
