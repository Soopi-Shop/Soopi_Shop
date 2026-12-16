package vn.soopishop.user;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.clerk.ClerkApiClient;
import vn.soopishop.clerk.ClerkUser;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.util.Map;
import java.util.Optional;

/** Keeps users in sync with Clerk (QM-SEC-03: no password ever stored here). */
@Service
public class UserAccountService {

    private static final Logger log = LoggerFactory.getLogger(UserAccountService.class);

    public enum SyncAction { CREATED, UPDATED, LOCKED, ALREADY_PROCESSED }

    public record SyncResult(String clerkUserId, Long internalUserId, SyncAction action, User.Role role, User.Status status) {}

    private final UserRepository users;
    private final JdbcClient jdbc;
    private final ClerkApiClient clerk;
    private final AdminUserRepository administration;

    public UserAccountService(UserRepository users, JdbcClient jdbc, ClerkApiClient clerk, AdminUserRepository administration) {
        this.users = users;
        this.jdbc = jdbc;
        this.clerk = clerk;
        this.administration = administration;
    }

    /** Called on every authenticated request; provisions just-in-time when the webhook is late. */
    @Transactional
    public User loadOrProvision(String clerkUserId) {
        if (administration.deletedOnClerk(clerkUserId)) throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        Optional<User> existing = users.findByClerkUserId(clerkUserId);
        if (existing.isPresent()) {
            return existing.get();
        }
        ClerkUser fetched = clerk.fetchUser(clerkUserId)
                .filter(u -> u.primaryEmail() != null)
                .orElseThrow(UserAccountService::notSynced);
        SyncResult synced = upsert(fetched);
        if (synced.status() == User.Status.LOCKED) throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        log.info("JIT-provisioned user {}", clerkUserId);
        return users.findByClerkUserId(clerkUserId).orElseThrow(UserAccountService::notSynced);
    }

    /**
     * Idempotent: ON CONFLICT on clerk_user_id makes webhook retries and a racing JIT insert safe.
     * Never touches role/status, so a resync cannot unlock or demote an account.
     */
    @Transactional
    public SyncResult upsert(ClerkUser u) {
        if (u.id() == null || u.primaryEmail() == null) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Thiếu data.id hoặc email chính từ Clerk", null);
        }
        administration.lockAdministration();
        if (administration.deletedOnClerk(u.id())) {
            var deleted = administration.findActor(u.id());
            return new SyncResult(u.id(), deleted.map(AdminUserDtos.Account::id).orElse(null), SyncAction.ALREADY_PROCESSED,
                    deleted.map(AdminUserDtos.Account::role).orElse(null), User.Status.LOCKED);
        }
        Optional<Map<String, Object>> row = jdbc.sql("""
                        INSERT INTO users (clerk_user_id, full_name, email, phone)
                        VALUES (:id, :name, :email, :phone)
                        ON CONFLICT (clerk_user_id) DO UPDATE
                           SET full_name = CASE WHEN users.profile_customized_at IS NULL THEN EXCLUDED.full_name ELSE users.full_name END,
                               email = EXCLUDED.email,
                               phone = CASE WHEN users.profile_customized_at IS NULL THEN COALESCE(EXCLUDED.phone, users.phone) ELSE users.phone END,
                               updated_at = NOW()
                         WHERE (users.full_name, users.email, users.phone)
                               IS DISTINCT FROM (
                                   CASE WHEN users.profile_customized_at IS NULL THEN EXCLUDED.full_name ELSE users.full_name END,
                                   EXCLUDED.email,
                                   CASE WHEN users.profile_customized_at IS NULL THEN COALESCE(EXCLUDED.phone, users.phone) ELSE users.phone END
                               )
                        RETURNING id, role, status, (xmax = 0) AS inserted
                        """)
                .param("id", u.id())
                .param("name", u.fullName())
                .param("email", u.primaryEmail().toLowerCase())
                .param("phone", truncate(u.primaryPhone(), 20))
                .query()
                .listOfRows().stream().findFirst();

        if (row.isEmpty()) { // conflict row existed and nothing changed
            var user = administration.findActor(u.id()).orElseThrow();
            return new SyncResult(u.id(), user.id(), SyncAction.ALREADY_PROCESSED, user.role(), user.status());
        }
        Map<String, Object> r = row.get();
        return new SyncResult(u.id(), ((Number) r.get("id")).longValue(),
                Boolean.TRUE.equals(r.get("inserted")) ? SyncAction.CREATED : SyncAction.UPDATED,
                User.Role.valueOf((String) r.get("role")), User.Status.valueOf((String) r.get("status")));
    }

    /** user.deleted: FKs are ON DELETE RESTRICT (orders, reviews), so lock instead of deleting. */
    @Transactional
    public SyncResult lockDeleted(String clerkUserId) {
        administration.lockAdministration();
        var found = administration.findActor(clerkUserId);
        boolean lastAdmin = found.filter(user -> user.role() == User.Role.ADMIN && user.status() == User.Status.ACTIVE
                && user.clerkDeletedAt() == null).isPresent() && administration.countActiveAdmins() <= 1;
        administration.markDeleted(clerkUserId);
        if (found.isEmpty()) {
            return new SyncResult(clerkUserId, null, SyncAction.ALREADY_PROCESSED, null, null);
        }
        var user = found.get();
        jdbc.sql("UPDATE users SET status = 'LOCKED', updated_at = NOW() WHERE id = :id AND status <> 'LOCKED'")
                .param("id", user.id()).update();
        if (lastAdmin) {
            log.warn("SECURITY_LAST_ADMIN_DELETED clerkUserId={} internalUserId={}; no active Admin remains. "
                    + "Recovery: docs/N1-29-admin-account-management.md", clerkUserId, user.id());
        }
        return new SyncResult(clerkUserId, user.id(), user.clerkDeletedAt() == null ? SyncAction.LOCKED : SyncAction.ALREADY_PROCESSED,
                user.role(), User.Status.LOCKED);
    }

    private static BusinessException notSynced() {
        return new BusinessException(ErrorCode.AUTH_USER_NOT_SYNCED, null, Map.of("retryAfterMs", 1000));
    }

    private static String truncate(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }
}
