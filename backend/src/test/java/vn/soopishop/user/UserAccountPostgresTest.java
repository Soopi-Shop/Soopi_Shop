package vn.soopishop.user;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.core.read.ListAppender;
import ch.qos.logback.classic.spi.ILoggingEvent;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.slf4j.LoggerFactory;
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
import vn.soopishop.clerk.ClerkApiClient;
import vn.soopishop.clerk.ClerkUser;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

// A real PostgreSQL database and Spring transaction proxies; these tests must not silently skip in CI.
@Testcontainers(disabledWithoutDocker = true)
class UserAccountPostgresTest {
    @Container static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;
    JdbcTemplate jdbc;
    JdbcClient client;
    DataSourceTransactionManager transactions;
    AdminUserRepository repository;
    AdminUserService admin;
    UserAccountService sync;
    ClerkApiClient clerk;

    @BeforeAll static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }
    @BeforeEach void setup() {
        jdbc = new JdbcTemplate(source);
        jdbc.execute("TRUNCATE users, clerk_user_deletions RESTART IDENTITY CASCADE");
        client = JdbcClient.create(source);
        transactions = new DataSourceTransactionManager(source);
        repository = new AdminUserRepository(client);
        admin = proxy(new AdminUserService(repository));
        clerk = mock(ClerkApiClient.class);
        UserRepository users = mock(UserRepository.class);
        when(users.findByClerkUserId(anyString())).thenAnswer(call -> client.sql("SELECT * FROM users WHERE clerk_user_id = :id")
                .param("id", call.getArgument(0)).query(User.class).optional());
        sync = proxy(new UserAccountService(users, client, clerk, repository));
        insert("user_admin", "ADMIN");
    }
    @SuppressWarnings("unchecked")
    private <T> T proxy(T target) {
        var advice = new TransactionInterceptor();
        advice.setTransactionManager(transactions);
        advice.setTransactionAttributeSource(new AnnotationTransactionAttributeSource());
        var factory = new ProxyFactory(target);
        factory.setProxyTargetClass(true);
        factory.addAdvice(advice);
        return (T) factory.getProxy();
    }
    private long insert(String id, String role) {
        return client.sql("INSERT INTO users (clerk_user_id, full_name, email, role) VALUES (:id, :id, :email, :role) RETURNING id")
                .param("id", id).param("email", id + "@example.com").param("role", role).query(Long.class).single();
    }
    private ClerkUser clerkUser(String id) {
        return new ClerkUser(id, "Test", "User", "email_1", List.of(new ClerkUser.EmailAddress("email_1", id + "@example.com")), null, List.of());
    }
    private void expect(ErrorCode code, Runnable operation) {
        assertEquals(code, assertThrows(BusinessException.class, operation::run).code());
    }

    @Test void deletingLastAdminLocksAndWarnsExactlyOnceWithRecoveryMarker() {
        Logger logger = (Logger) LoggerFactory.getLogger(UserAccountService.class);
        var messages = new ListAppender<ILoggingEvent>(); messages.start(); logger.addAppender(messages);
        try {
            assertEquals(UserAccountService.SyncAction.LOCKED, sync.lockDeleted("user_admin").action());
            var deleted = admin.list("", null, null, 0, 20).items().getFirst();
            assertEquals(User.Status.LOCKED, deleted.status()); assertNotNull(deleted.clerkDeletedAt());
            assertEquals(0, repository.countActiveAdmins());
            sync.lockDeleted("user_admin");
            assertEquals(deleted.clerkDeletedAt(), admin.list("", null, null, 0, 20).items().getFirst().clerkDeletedAt());
            assertEquals(1, messages.list.stream().filter(event -> event.getFormattedMessage().contains("SECURITY_LAST_ADMIN_DELETED")).count());
            assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM clerk_user_deletions", Integer.class));
            expect(ErrorCode.AUTH_ACCOUNT_LOCKED, () -> sync.loadOrProvision("user_admin"));
        } finally { logger.detachAppender(messages); messages.stop(); }
    }

    @Test void deletedUsersCannotBeUnlockedOrRecreatedByDelayedEventsOrJit() {
        long id = insert("user_customer", "CUSTOMER");
        sync.lockDeleted("user_customer");
        expect(ErrorCode.USER_DELETED_ON_CLERK, () -> admin.changeStatus("user_admin", id, User.Status.ACTIVE));
        expect(ErrorCode.USER_DELETED_ON_CLERK, () -> admin.changeRole("user_admin", id, User.Role.ADMIN));
        sync.upsert(clerkUser("user_customer"));
        expect(ErrorCode.AUTH_ACCOUNT_LOCKED, () -> sync.loadOrProvision("user_customer"));
        assertEquals("LOCKED", jdbc.queryForObject("SELECT status FROM users WHERE id = ?", String.class, id));
        verify(clerk, never()).fetchUser(anyString());
    }

    @Test void deletionBeforeCreationIsRememberedWithoutLocalUserRow() {
        sync.lockDeleted("user_never_synced");
        sync.upsert(clerkUser("user_never_synced"));
        expect(ErrorCode.AUTH_ACCOUNT_LOCKED, () -> sync.loadOrProvision("user_never_synced"));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM users WHERE clerk_user_id = 'user_never_synced'", Integer.class));
        verify(clerk, never()).fetchUser(anyString());
    }

    @Test void profileUpdatesPreserveAdministrativeRoleAndLock() {
        long id = insert("user_staff", "STAFF");
        admin.changeStatus("user_admin", id, User.Status.LOCKED);
        assertEquals(UserAccountService.SyncAction.UPDATED, sync.upsert(clerkUser("user_staff")).action());
        assertEquals(UserAccountService.SyncAction.ALREADY_PROCESSED, sync.upsert(clerkUser("user_staff")).action());
        var account = admin.list("user_staff", null, null, 0, 20).items().getFirst();
        assertEquals(User.Role.STAFF, account.role()); assertEquals(User.Status.LOCKED, account.status());
    }

    @Test void deletionCommittedWhileJitIsFetchingCannotResurrectIdentity() throws Exception {
        var executor = Executors.newSingleThreadExecutor();
        when(clerk.fetchUser("user_race")).thenAnswer(call -> {
            executor.submit(() -> sync.lockDeleted("user_race")).get(10, TimeUnit.SECONDS);
            return Optional.of(clerkUser("user_race"));
        });
        try {
            expect(ErrorCode.AUTH_ACCOUNT_LOCKED, () -> sync.loadOrProvision("user_race"));
            assertTrue(repository.deletedOnClerk("user_race"));
            assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM users WHERE clerk_user_id = 'user_race'", Integer.class));
        } finally { executor.shutdownNow(); }
    }

    @Test void countAndRowsUseTheSameSnapshotDuringConcurrentCreation() {
        var executor = Executors.newSingleThreadExecutor();
        var inserted = new AtomicBoolean();
        JdbcClient observed = sql -> {
            if (sql.startsWith("SELECT u.*") && inserted.compareAndSet(false, true)) {
                try { executor.submit(() -> insert("user_concurrent", "CUSTOMER")).get(10, TimeUnit.SECONDS); }
                catch (Exception exception) { throw new AssertionError(exception); }
            }
            return client.sql(sql);
        };
        AdminUserService snapshotService = proxy(new AdminUserService(new AdminUserRepository(observed)));
        try {
            var page = snapshotService.list("", null, null, 0, 20);
            assertEquals(1, page.totalElements()); assertEquals(1, page.items().size());
            assertEquals(2, admin.list("", null, null, 0, 20).totalElements());
        } finally { executor.shutdownNow(); }
    }

    @Test void webhookDeletionAndRoleChangeSerializeAndLeaveNoDeletedActiveIdentity() throws Exception {
        long id = insert("user_second_admin", "ADMIN");
        var executor = Executors.newFixedThreadPool(2);
        var start = new CountDownLatch(1);
        try {
            var deleted = executor.submit(() -> { start.await(); return sync.lockDeleted("user_second_admin"); });
            var changed = executor.submit(() -> {
                start.await();
                try { admin.changeRole("user_admin", id, User.Role.STAFF); }
                catch (BusinessException exception) { assertEquals(ErrorCode.USER_DELETED_ON_CLERK, exception.code()); }
                return null;
            });
            start.countDown(); deleted.get(10, TimeUnit.SECONDS); changed.get(10, TimeUnit.SECONDS);
            var account = admin.list("user_second_admin", null, null, 0, 20).items().getFirst();
            assertNotNull(account.clerkDeletedAt()); assertEquals(User.Status.LOCKED, account.status());
            assertEquals(1, repository.countActiveAdmins());
        } finally { start.countDown(); executor.shutdownNow(); }
    }

    @Test void documentedRecoveryPromotesALiveReplacementAndRejectsDeletedIdentity() throws Exception {
        sync.lockDeleted("user_admin");
        insert("user_recovery", "CUSTOMER");
        String document = java.nio.file.Files.readString(java.nio.file.Path.of("..", "docs", "N1-29-admin-account-management.md"));
        int start = document.indexOf("```sql") + "```sql".length();
        String script = document.substring(start, document.indexOf("```", start));
        jdbc.execute(script.replace("user_REPLACE_WITH_VERIFIED_LIVE_ID", "user_recovery"));
        assertEquals(1, repository.countActiveAdmins());
        assertEquals(User.Role.ADMIN, admin.list("user_recovery", null, null, 0, 20).items().getFirst().role());
        assertThrows(org.springframework.dao.DataAccessException.class,
                () -> jdbc.execute(script.replace("user_REPLACE_WITH_VERIFIED_LIVE_ID", "user_admin")));
        assertTrue(repository.deletedOnClerk("user_admin"));
        assertEquals("LOCKED", jdbc.queryForObject("SELECT status FROM users WHERE clerk_user_id = 'user_admin'", String.class));
    }
}
