package vn.soopishop.voucher;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import static vn.soopishop.voucher.VoucherDtos.*;

@Repository
public class VoucherRepository {
    private final JdbcClient jdbc;

    public record CartCategorySubtotal(long categoryId, BigDecimal subtotal) {}
    public record UserAccess(long id, String role, String status) {}

    private static final RowMapper<VoucherAdminView> MAPPER = (rs, rowNum) -> new VoucherAdminView(
            rs.getLong("id"),
            rs.getString("code"),
            rs.getString("name"),
            DiscountType.valueOf(rs.getString("discount_type")),
            rs.getBigDecimal("discount_value"),
            rs.getBigDecimal("max_discount_amount"),
            rs.getBigDecimal("min_order_value"),
            rs.getInt("usage_limit"),
            rs.getInt("used_count"),
            rs.getInt("per_user_limit"),
            rs.getObject("applicable_category_id", Long.class),
            rs.getString("applicable_category_name"),
            rs.getObject("start_at", OffsetDateTime.class),
            rs.getObject("end_at", OffsetDateTime.class),
            rs.getBoolean("is_active"),
            rs.getObject("created_at", OffsetDateTime.class)
    );

    /** A category and its active descendants; checkout uses the same query so both accept the same items. */
    public static final String ACTIVE_CATEGORY_TREE = """
            WITH RECURSIVE category_tree AS (
                SELECT id FROM categories WHERE id = :id AND is_active
                UNION
                SELECT child.id FROM categories child
                JOIN category_tree parent ON child.parent_id = parent.id
                WHERE child.is_active
            )
            SELECT id FROM category_tree
            """;

    private static final String FROM_VOUCHERS = """
             FROM vouchers v
             LEFT JOIN categories c ON c.id = v.applicable_category_id
            """;

    private static final String SELECT_VOUCHERS = """
            SELECT v.id, v.code, v.name, v.discount_type, v.discount_value, v.max_discount_amount,
                   v.min_order_value, v.usage_limit, v.used_count, v.per_user_limit,
                   v.applicable_category_id, c.name AS applicable_category_name,
                   v.start_at, v.end_at, v.is_active, v.created_at
            """ + FROM_VOUCHERS;

    private static final String FILTER = """
             WHERE (:query = '' OR POSITION(LOWER(:query) IN LOWER(v.code || ' ' || v.name)) > 0)
               AND (:activeFilter = '' OR (:activeFilter = 'true' AND v.is_active = TRUE) OR (:activeFilter = 'false' AND v.is_active = FALSE))
               AND (:discountType = '' OR v.discount_type = :discountType)
            """;

    public VoucherRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public VoucherPage search(String query, Boolean active, DiscountType discountType, int page, int size) {
        String activeFilter = active == null ? "" : Boolean.toString(active);
        String discountTypeFilter = discountType == null ? "" : discountType.name();
        long count = jdbc.sql("SELECT COUNT(*)" + FROM_VOUCHERS + FILTER)
                .param("query", query)
                .param("activeFilter", activeFilter)
                .param("discountType", discountTypeFilter)
                .query(Long.class)
                .single();
        List<VoucherAdminView> items = jdbc.sql(SELECT_VOUCHERS + FILTER + " ORDER BY v.created_at DESC, v.id DESC LIMIT :limit OFFSET :offset")
                .param("query", query)
                .param("activeFilter", activeFilter)
                .param("discountType", discountTypeFilter)
                .param("limit", size)
                .param("offset", (long) page * size)
                .query(MAPPER)
                .list();
        return new VoucherPage(items, page, size, count, (count + size - 1) / size);
    }

    public Optional<VoucherAdminView> findById(long id) {
        return jdbc.sql(SELECT_VOUCHERS + " WHERE v.id = :id")
                .param("id", id)
                .query(MAPPER)
                .optional();
    }

    public Optional<VoucherAdminView> findByIdForUpdate(long id) {
        return jdbc.sql(SELECT_VOUCHERS + " WHERE v.id = :id FOR UPDATE OF v")
                .param("id", id).query(MAPPER).optional();
    }

    public Optional<VoucherAdminView> findByCodeIgnoreCase(String code) {
        return jdbc.sql(SELECT_VOUCHERS + " WHERE UPPER(v.code) = UPPER(:code)")
                .param("code", code)
                .query(MAPPER)
                .optional();
    }

    public boolean existsByCodeIgnoreCase(String code, Long excludeId) {
        if (excludeId == null) {
            return jdbc.sql("SELECT EXISTS(SELECT 1 FROM vouchers WHERE UPPER(code) = UPPER(:code))")
                    .param("code", code)
                    .query(Boolean.class)
                    .single();
        }
        return jdbc.sql("SELECT EXISTS(SELECT 1 FROM vouchers WHERE UPPER(code) = UPPER(:code) AND id <> :id)")
                .param("code", code)
                .param("id", excludeId)
                .query(Boolean.class)
                .single();
    }

    public boolean categoryExists(long categoryId) {
        return jdbc.sql("SELECT EXISTS(SELECT 1 FROM categories WHERE id = :id AND is_active)")
                .param("id", categoryId)
                .query(Boolean.class)
                .single();
    }

    public Optional<UserAccess> findUserAccessByClerkId(String clerkUserId) {
        return jdbc.sql("SELECT id, role, status FROM users WHERE clerk_user_id = :clerkUserId")
                .param("clerkUserId", clerkUserId)
                .query((rs, row) -> new UserAccess(
                        rs.getLong("id"),
                        rs.getString("role"),
                        rs.getString("status")
                ))
                .optional();
    }

    public List<CartCategorySubtotal> findCartSubtotals(long userId) {
        return jdbc.sql("""
                SELECT p.category_id, SUM(i.quantity * v.sale_price) AS subtotal
                FROM carts c
                JOIN cart_items i ON i.cart_id = c.id
                JOIN product_variants v ON v.id = i.variant_id
                JOIN products p ON p.id = v.product_id
                WHERE c.user_id = :userId
                GROUP BY p.category_id
                """)
                .param("userId", userId)
                .query((rs, row) -> new CartCategorySubtotal(rs.getLong("category_id"), rs.getBigDecimal("subtotal")))
                .list();
    }

    public boolean hasInactiveCartItems(long userId) {
        return jdbc.sql("""
                SELECT EXISTS (
                    SELECT 1 FROM carts cart
                    JOIN cart_items i ON i.cart_id = cart.id
                    JOIN product_variants v ON v.id = i.variant_id
                    JOIN products p ON p.id = v.product_id
                    JOIN categories c ON c.id = p.category_id
                    JOIN brands b ON b.id = p.brand_id
                    WHERE cart.user_id = :userId
                      AND (NOT v.is_active OR p.status = 'INACTIVE' OR NOT c.is_active OR NOT b.is_active)
                )
                """).param("userId", userId).query(Boolean.class).single();
    }

    public List<Long> activeCategoryTree(long categoryId) {
        return jdbc.sql(ACTIVE_CATEGORY_TREE).param("id", categoryId).query(Long.class).list();
    }

    public int countActiveUserOrdersWithVoucher(long userId, long voucherId) {
        return jdbc.sql("""
                SELECT COUNT(*)
                FROM orders
                WHERE user_id = :userId
                  AND voucher_id = :voucherId
                  AND status <> 'CANCELLED'
                """)
                .param("userId", userId)
                .param("voucherId", voucherId)
                .query(Integer.class)
                .single();
    }

    public VoucherAdminView insert(VoucherInput input) {
        long id = jdbc.sql("""
                INSERT INTO vouchers (
                    code, name, discount_type, discount_value, max_discount_amount,
                    min_order_value, usage_limit, per_user_limit, applicable_category_id,
                    start_at, end_at, is_active
                ) VALUES (
                    :code, :name, :discountType, :discountValue, :maxDiscountAmount,
                    :minOrderValue, :usageLimit, :perUserLimit, :applicableCategoryId,
                    :startAt, :endAt, :isActive
                ) RETURNING id
                """)
                .param("code", input.code())
                .param("name", input.name())
                .param("discountType", input.discountType().name())
                .param("discountValue", input.discountValue())
                .param("maxDiscountAmount", input.maxDiscountAmount())
                .param("minOrderValue", input.minOrderValue())
                .param("usageLimit", input.usageLimit())
                .param("perUserLimit", input.perUserLimit())
                .param("applicableCategoryId", input.applicableCategoryId())
                .param("startAt", input.startAt())
                .param("endAt", input.endAt())
                .param("isActive", input.active())
                .query(Long.class)
                .single();
        return findById(id).orElseThrow();
    }

    public Optional<VoucherAdminView> update(long id, VoucherInput input) {
        int updated = jdbc.sql("""
                UPDATE vouchers
                SET code = :code,
                    name = :name,
                    discount_type = :discountType,
                    discount_value = :discountValue,
                    max_discount_amount = :maxDiscountAmount,
                    min_order_value = :minOrderValue,
                    usage_limit = :usageLimit,
                    per_user_limit = :perUserLimit,
                    applicable_category_id = :applicableCategoryId,
                    start_at = :startAt,
                    end_at = :endAt,
                    is_active = :isActive
                WHERE id = :id
                """)
                .param("id", id)
                .param("code", input.code())
                .param("name", input.name())
                .param("discountType", input.discountType().name())
                .param("discountValue", input.discountValue())
                .param("maxDiscountAmount", input.maxDiscountAmount())
                .param("minOrderValue", input.minOrderValue())
                .param("usageLimit", input.usageLimit())
                .param("perUserLimit", input.perUserLimit())
                .param("applicableCategoryId", input.applicableCategoryId())
                .param("startAt", input.startAt())
                .param("endAt", input.endAt())
                .param("isActive", input.active())
                .update();
        return updated == 0 ? Optional.empty() : findById(id);
    }

    public Optional<VoucherAdminView> updateStatus(long id, boolean active) {
        int updated = jdbc.sql("UPDATE vouchers SET is_active = :isActive WHERE id = :id")
                .param("id", id)
                .param("isActive", active)
                .update();
        return updated == 0 ? Optional.empty() : findById(id);
    }

    public List<PublicVoucherView> findPublicActive(OffsetDateTime now) {
        return jdbc.sql("""
                SELECT v.code, v.name, v.discount_type, v.discount_value, v.max_discount_amount,
                       v.min_order_value, v.applicable_category_id, c.name AS applicable_category_name,
                       v.start_at, v.end_at
                FROM vouchers v
                LEFT JOIN categories c ON c.id = v.applicable_category_id
                WHERE v.is_active = TRUE
                  AND v.start_at <= :now
                  AND v.end_at >= :now
                  AND v.used_count < v.usage_limit
                  AND (v.applicable_category_id IS NULL OR c.is_active = TRUE)
                ORDER BY v.end_at ASC, v.id ASC
                """)
                .param("now", now)
                .query((rs, rowNum) -> new PublicVoucherView(
                        rs.getString("code"),
                        rs.getString("name"),
                        DiscountType.valueOf(rs.getString("discount_type")),
                        rs.getBigDecimal("discount_value"),
                        rs.getBigDecimal("max_discount_amount"),
                        rs.getBigDecimal("min_order_value"),
                        rs.getObject("applicable_category_id", Long.class),
                        rs.getString("applicable_category_name"),
                        rs.getObject("start_at", OffsetDateTime.class),
                        rs.getObject("end_at", OffsetDateTime.class)
                ))
                .list();
    }
}
