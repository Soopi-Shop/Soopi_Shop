package vn.soopishop.review;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.soopishop.review.ReviewDtos.AdminReviewItem;
import vn.soopishop.review.ReviewDtos.AdminReviewSort;
import vn.soopishop.review.ReviewDtos.EligibleOrderItem;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Repository
public class ReviewRepository {

    public record ProductRef(long id, String status) {}

    public record RatingStats(BigDecimal avgRating, int reviewCount) {}

    public record InsertedReview(long id, OffsetDateTime createdAt, OffsetDateTime updatedAt) {}

    public record AdminReviewPage(List<AdminReviewItem> items, long totalElements) {}

    private final JdbcClient jdbc;

    public ReviewRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<ProductRef> findProduct(long productId) {
        return jdbc.sql("SELECT id, status FROM products WHERE id = :productId")
                .param("productId", productId)
                .query((rs, i) -> new ProductRef(rs.getLong("id"), rs.getString("status")))
                .optional();
    }

    public Optional<ProductRef> lockProduct(long productId) {
        return jdbc.sql("SELECT id, status FROM products WHERE id = :productId FOR UPDATE")
                .param("productId", productId)
                .query((rs, i) -> new ProductRef(rs.getLong("id"), rs.getString("status")))
                .optional();
    }

    public boolean hasCompletedOrderWithProduct(long userId, long orderId, long productId) {
        return Boolean.TRUE.equals(jdbc.sql("""
                SELECT EXISTS (
                    SELECT 1
                    FROM orders o
                    JOIN order_items oi ON oi.order_id = o.id
                    WHERE o.id = :orderId
                      AND o.user_id = :userId
                      AND o.status = 'COMPLETED'
                      AND oi.product_id = :productId
                )
                """)
                .param("userId", userId)
                .param("orderId", orderId)
                .param("productId", productId)
                .query(Boolean.class)
                .single());
    }

    public boolean existsReview(long userId, long productId, long orderId) {
        return Boolean.TRUE.equals(jdbc.sql("""
                SELECT EXISTS (
                    SELECT 1
                    FROM reviews
                    WHERE user_id = :userId
                      AND product_id = :productId
                      AND order_id = :orderId
                )
                """)
                .param("userId", userId)
                .param("productId", productId)
                .param("orderId", orderId)
                .query(Boolean.class)
                .single());
    }

    public List<EligibleOrderItem> findEligibleCompletedOrders(long userId, long productId) {
        return jdbc.sql("""
                SELECT DISTINCT o.id, o.order_code, o.created_at
                FROM orders o
                JOIN order_items oi ON oi.order_id = o.id
                WHERE o.user_id = :userId
                  AND o.status = 'COMPLETED'
                  AND oi.product_id = :productId
                  AND NOT EXISTS (
                      SELECT 1
                      FROM reviews r
                      WHERE r.user_id = :userId
                        AND r.product_id = :productId
                        AND r.order_id = o.id
                  )
                ORDER BY o.created_at DESC, o.id DESC
                """)
                .param("userId", userId)
                .param("productId", productId)
                .query((rs, i) -> new EligibleOrderItem(
                        rs.getLong("id"),
                        rs.getString("order_code"),
                        rs.getObject("created_at", OffsetDateTime.class)))
                .list();
    }

    public long countReviewedCompletedOrders(long userId, long productId) {
        return jdbc.sql("""
                SELECT COUNT(DISTINCT o.id)
                FROM orders o
                JOIN order_items oi ON oi.order_id = o.id
                JOIN reviews r ON r.order_id = o.id AND r.user_id = o.user_id AND r.product_id = oi.product_id
                WHERE o.user_id = :userId
                  AND o.status = 'COMPLETED'
                  AND oi.product_id = :productId
                """)
                .param("userId", userId)
                .param("productId", productId)
                .query(Long.class)
                .single();
    }

    public InsertedReview insertReview(long userId, long productId, long orderId, int rating, String comment) {
        return jdbc.sql("""
                INSERT INTO reviews (user_id, product_id, order_id, rating, comment, is_verified_purchase, is_visible)
                VALUES (:userId, :productId, :orderId, :rating, :comment, TRUE, TRUE)
                RETURNING id, created_at, updated_at
                """)
                .param("userId", userId)
                .param("productId", productId)
                .param("orderId", orderId)
                .param("rating", rating)
                .param("comment", comment)
                .query((rs, i) -> new InsertedReview(
                        rs.getLong("id"),
                        rs.getObject("created_at", OffsetDateTime.class),
                        rs.getObject("updated_at", OffsetDateTime.class)))
                .single();
    }

    public RatingStats recalculateProductRating(long productId) {
        return jdbc.sql("""
                UPDATE products p
                SET avg_rating = COALESCE(stats.avg_rating, 0.00),
                    review_count = COALESCE(stats.review_count, 0),
                    updated_at = NOW()
                FROM (
                    SELECT ROUND(AVG(r.rating)::numeric, 2) AS avg_rating,
                           COUNT(*)::int AS review_count
                    FROM reviews r
                    WHERE r.product_id = :productId
                      AND r.is_visible = TRUE
                ) stats
                WHERE p.id = :productId
                RETURNING p.avg_rating, p.review_count
                """)
                .param("productId", productId)
                .query((rs, i) -> new RatingStats(rs.getBigDecimal("avg_rating"), rs.getInt("review_count")))
                .single();
    }

    public Optional<Long> findProductIdByReviewId(long reviewId) {
        return jdbc.sql("SELECT product_id FROM reviews WHERE id = :reviewId")
                .param("reviewId", reviewId)
                .query(Long.class)
                .optional();
    }

    public int updateVisibility(long reviewId, boolean visible) {
        return jdbc.sql("""
                UPDATE reviews
                SET is_visible = :visible,
                    updated_at = NOW()
                WHERE id = :reviewId
                """)
                .param("reviewId", reviewId)
                .param("visible", visible)
                .update();
    }

    public Optional<AdminReviewItem> findAdminReviewById(long reviewId) {
        return jdbc.sql("""
                SELECT r.id, r.product_id, p.name AS product_name, p.slug AS product_slug,
                       p.avg_rating AS product_avg_rating, p.review_count AS product_review_count,
                       r.order_id, o.order_code, r.user_id,
                       COALESCE(NULLIF(TRIM(u.full_name), ''), 'Khách hàng') AS reviewer_name,
                       u.email AS reviewer_email,
                       r.rating, r.comment, r.is_verified_purchase, r.is_visible,
                       r.created_at, r.updated_at
                FROM reviews r
                JOIN products p ON p.id = r.product_id
                JOIN orders o ON o.id = r.order_id
                JOIN users u ON u.id = r.user_id
                WHERE r.id = :reviewId
                """)
                .param("reviewId", reviewId)
                .query(ReviewRepository::mapAdminReview)
                .optional();
    }

    public AdminReviewPage findAdminReviews(Boolean visible, Integer rating, Long productId, String keyword,
                                            OffsetDateTime fromInclusive, OffsetDateTime toExclusive,
                                            AdminReviewSort sort, int page, int size) {
        List<String> where = new ArrayList<>();
        Map<String, Object> params = new HashMap<>();

        if (visible != null) {
            where.add("r.is_visible = :visible");
            params.put("visible", visible);
        }
        if (rating != null) {
            where.add("r.rating = :rating");
            params.put("rating", rating);
        }
        if (productId != null) {
            where.add("r.product_id = :productId");
            params.put("productId", productId);
        }
        if (keyword != null && !keyword.isBlank()) {
            where.add("""
                    (p.name ILIKE :kw ESCAPE '\\'
                     OR o.order_code ILIKE :kw ESCAPE '\\'
                     OR u.full_name ILIKE :kw ESCAPE '\\'
                     OR u.email ILIKE :kw ESCAPE '\\'
                     OR COALESCE(r.comment, '') ILIKE :kw ESCAPE '\\')
                    """);
            params.put("kw", "%" + escapeLike(keyword.trim()) + "%");
        }
        if (fromInclusive != null) {
            where.add("r.created_at >= :fromInclusive");
            params.put("fromInclusive", fromInclusive);
        }
        if (toExclusive != null) {
            where.add("r.created_at < :toExclusive");
            params.put("toExclusive", toExclusive);
        }

        String whereClause = where.isEmpty() ? "" : "WHERE " + String.join(" AND ", where);
        String fromJoin = """
                FROM reviews r
                JOIN products p ON p.id = r.product_id
                JOIN orders o ON o.id = r.order_id
                JOIN users u ON u.id = r.user_id
                """;

        long total = jdbc.sql("SELECT COUNT(*) " + fromJoin + whereClause)
                .params(params)
                .query(Long.class)
                .single();
        if (total == 0) {
            return new AdminReviewPage(List.of(), 0);
        }

        AdminReviewSort resolvedSort = sort == null ? AdminReviewSort.CREATED_AT_DESC : sort;
        params.put("limit", size);
        params.put("offset", (long) page * size);

        List<AdminReviewItem> items = jdbc.sql("""
                SELECT r.id, r.product_id, p.name AS product_name, p.slug AS product_slug,
                       p.avg_rating AS product_avg_rating, p.review_count AS product_review_count,
                       r.order_id, o.order_code, r.user_id,
                       COALESCE(NULLIF(TRIM(u.full_name), ''), 'Khách hàng') AS reviewer_name,
                       u.email AS reviewer_email,
                       r.rating, r.comment, r.is_verified_purchase, r.is_visible,
                       r.created_at, r.updated_at
                """ + fromJoin + whereClause + "\n" + resolvedSort.orderByClause() + "\nLIMIT :limit OFFSET :offset")
                .params(params)
                .query(ReviewRepository::mapAdminReview)
                .list();

        return new AdminReviewPage(items, total);
    }

    private static AdminReviewItem mapAdminReview(java.sql.ResultSet rs, int rowNum) throws java.sql.SQLException {
        return new AdminReviewItem(
                rs.getLong("id"),
                rs.getLong("product_id"),
                rs.getString("product_name"),
                rs.getString("product_slug"),
                rs.getBigDecimal("product_avg_rating"),
                rs.getInt("product_review_count"),
                rs.getLong("order_id"),
                rs.getString("order_code"),
                rs.getLong("user_id"),
                rs.getString("reviewer_name"),
                rs.getString("reviewer_email"),
                rs.getInt("rating"),
                rs.getString("comment"),
                rs.getBoolean("is_verified_purchase"),
                rs.getBoolean("is_visible"),
                rs.getObject("created_at", OffsetDateTime.class),
                rs.getObject("updated_at", OffsetDateTime.class)
        );
    }

    private static String escapeLike(String raw) {
        return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
