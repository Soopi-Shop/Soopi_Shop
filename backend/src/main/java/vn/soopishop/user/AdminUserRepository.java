package vn.soopishop.user;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import static vn.soopishop.user.AdminUserDtos.*;

@Repository
public class AdminUserRepository {
    private final JdbcClient jdbc;
    private static final RowMapper<Account> MAPPER = (rs, row) -> new Account(
            rs.getLong("id"), rs.getString("clerk_user_id"), rs.getString("full_name"),
            rs.getString("email"), rs.getString("phone"), User.Role.valueOf(rs.getString("role")),
            User.Status.valueOf(rs.getString("status")), rs.getObject("created_at", OffsetDateTime.class),
            rs.getObject("updated_at", OffsetDateTime.class), rs.getObject("clerk_deleted_at", OffsetDateTime.class));
    private static final String FROM_USERS = " FROM users u LEFT JOIN clerk_user_deletions d ON d.clerk_user_id = u.clerk_user_id";
    private static final String SELECT_USERS = "SELECT u.*, d.deleted_at AS clerk_deleted_at" + FROM_USERS;
    private static final String FILTER = """
             WHERE (:query = '' OR POSITION(LOWER(:query) IN LOWER(full_name || ' ' || email || ' ' || COALESCE(phone, ''))) > 0)
               AND (:role = '' OR role = :role) AND (:status = '' OR status = :status)
            """;

    public AdminUserRepository(JdbcClient jdbc) { this.jdbc = jdbc; }

    public AccountPage search(String query, User.Role role, User.Status status, int page, int size) {
        String r = role == null ? "" : role.name();
        String s = status == null ? "" : status.name();
        long count = jdbc.sql("SELECT COUNT(*)" + FROM_USERS + FILTER)
                .param("query", query).param("role", r).param("status", s).query(Long.class).single();
        List<Account> items = jdbc.sql(SELECT_USERS + FILTER + " ORDER BY u.created_at DESC, u.id DESC LIMIT :limit OFFSET :offset")
                .param("query", query).param("role", r).param("status", s)
                .param("limit", size).param("offset", (long) page * size).query(MAPPER).list();
        return new AccountPage(items, page, size, count, (count + size - 1) / size);
    }

    // Every administrative role/status change uses this transaction-scoped PostgreSQL lock.
    // It serializes the actor recheck, last-admin check and update across application instances.
    public void lockAdministration() {
        jdbc.sql("SELECT pg_advisory_xact_lock(291029)").query(rs -> { rs.next(); return true; });
    }

    public Optional<Account> findById(long id) {
        return jdbc.sql(SELECT_USERS + " WHERE u.id = :id FOR UPDATE OF u").param("id", id).query(MAPPER).optional();
    }

    public Optional<Account> findActor(String clerkUserId) {
        return jdbc.sql(SELECT_USERS + " WHERE u.clerk_user_id = :id FOR UPDATE OF u")
                .param("id", clerkUserId).query(MAPPER).optional();
    }

    public long countActiveAdmins() {
        return jdbc.sql("SELECT COUNT(*)" + FROM_USERS + " WHERE u.role = 'ADMIN' AND u.status = 'ACTIVE' AND d.clerk_user_id IS NULL")
                .query(Long.class).single();
    }

    public Account update(long id, User.Role role, User.Status status) {
        jdbc.sql("UPDATE users SET role = :role, status = :status, updated_at = NOW() WHERE id = :id")
                .param("id", id).param("role", role.name()).param("status", status.name()).update();
        return findById(id).orElseThrow();
    }

    public boolean deletedOnClerk(String clerkUserId) {
        return jdbc.sql("SELECT EXISTS(SELECT 1 FROM clerk_user_deletions WHERE clerk_user_id = :id)")
                .param("id", clerkUserId).query(Boolean.class).single();
    }

    public void markDeleted(String clerkUserId) {
        jdbc.sql("INSERT INTO clerk_user_deletions (clerk_user_id) VALUES (:id) ON CONFLICT DO NOTHING")
                .param("id", clerkUserId).update();
    }
}
