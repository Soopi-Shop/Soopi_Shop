package vn.soopishop.user;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.soopishop.clerk.ClerkApiClient;
import vn.soopishop.clerk.ClerkUser;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.order.CheckoutRepository;
import vn.soopishop.user.UserProfileDtos.AddressRequest;
import vn.soopishop.user.UserProfileDtos.UpdateProfileRequest;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

/** Runs profile & address book SQL against PostgreSQL 16 with real Flyway constraints (skipped if Docker is absent). */
@Testcontainers(disabledWithoutDocker = true)
class UserProfilePostgresTest {

    @Container static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static DriverManagerDataSource source;

    JdbcTemplate jdbc;
    JdbcClient jdbcClient;
    UserAccountService accounts;
    UserAccountService realAccountService;
    UserProfileService service;
    CheckoutRepository checkoutRepository;
    User alice;
    User bob;

    @BeforeAll
    static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(source);
        jdbcClient = JdbcClient.create(source);
        jdbc.execute("TRUNCATE users, clerk_user_deletions RESTART IDENTITY CASCADE");

        alice = insertUser("clerk_alice", "Alice", "alice@soopi.vn");
        bob = insertUser("clerk_bob", "Bob", "bob@soopi.vn");

        accounts = Mockito.mock(UserAccountService.class);
        when(accounts.loadOrProvision("clerk_alice")).thenReturn(alice);
        when(accounts.loadOrProvision("clerk_bob")).thenReturn(bob);

        UserRepository userRepo = Mockito.mock(UserRepository.class);
        realAccountService = new UserAccountService(
                userRepo,
                jdbcClient,
                Mockito.mock(ClerkApiClient.class),
                new AdminUserRepository(jdbcClient)
        );

        service = new UserProfileService(accounts, new UserAddressRepository(jdbc));
        checkoutRepository = new CheckoutRepository(jdbc);
    }

    @Test
    void profileUpdateAndAddressBookEnforceOwnershipAndSingleDefaultForCheckout() {
        // 1. Update profile
        var updated = service.updateProfile("clerk_alice", new UpdateProfileRequest("Nguyễn Thị Alice", "090 123 4567"));
        assertEquals("Nguyễn Thị Alice", updated.fullName());
        assertEquals("0901234567", updated.phone());
        assertEquals("0901234567", jdbc.queryForObject("SELECT phone FROM users WHERE id = ?", String.class, alice.getId()));
        assertTrue(jdbc.queryForObject("SELECT profile_customized_at IS NOT NULL FROM users WHERE id = ?", Boolean.class, alice.getId()));

        service.updateProfile("clerk_alice", new UpdateProfileRequest("Nguyễn Thị Alice", ""));
        assertNull(jdbc.queryForObject("SELECT phone FROM users WHERE id = ?", String.class, alice.getId()));

        // 2. First address auto-becomes default
        var addr1 = service.createAddress("clerk_alice", new AddressRequest(
                "Alice", "0901234567", "TP.HCM", "Thủ Đức", "Linh Trung", "1 Võ Văn Ngân", false));
        assertTrue(addr1.isDefault());

        // 3. Second address with isDefault = true atomically switches default
        var addr2 = service.createAddress("clerk_alice", new AddressRequest(
                "Alice Office", "+84987654321", "TP.HCM", "Quận 1", "Bến Nghé", "2 Lê Lợi", true));
        assertTrue(addr2.isDefault());

        var checkoutAddrs = checkoutRepository.findAddresses(alice.getId());
        assertEquals(2, checkoutAddrs.size());
        assertEquals(addr2.id(), checkoutAddrs.get(0).id());
        assertTrue(checkoutAddrs.get(0).isDefault());
        assertFalse(checkoutAddrs.get(1).isDefault());

        // 4. Bob cannot mutate or delete Alice's address
        var forbiddenUpdate = assertThrows(BusinessException.class, () -> service.updateAddress("clerk_bob", addr2.id(),
                new AddressRequest("Bob", "0901234567", "HN", "Ba Đình", "Kim Mã", "99", true)));
        assertEquals(ErrorCode.USER_ADDRESS_NOT_FOUND, forbiddenUpdate.code());

        var forbiddenDefault = assertThrows(BusinessException.class, () -> service.setDefaultAddress("clerk_bob", addr2.id()));
        assertEquals(ErrorCode.USER_ADDRESS_NOT_FOUND, forbiddenDefault.code());

        var forbiddenDelete = assertThrows(BusinessException.class, () -> service.deleteAddress("clerk_bob", addr2.id()));
        assertEquals(ErrorCode.USER_ADDRESS_NOT_FOUND, forbiddenDelete.code());

        // 5. Deleting default promotes remaining address so checkout still has a default
        service.deleteAddress("clerk_alice", addr2.id());
        var remaining = service.listAddresses("clerk_alice");
        assertEquals(1, remaining.size());
        assertEquals(addr1.id(), remaining.get(0).id());
        assertTrue(remaining.get(0).isDefault());
    }

    @Test
    void clerkUpsertSyncsUncustomizedProfileAndPreservesCustomizedNameAndPhoneIncludingNull() {
        // Before customization: Clerk upsert updates name, email, and can clear phone to NULL
        realAccountService.upsert(clerkUser("clerk_alice", "Alice", "Initial", "alice@soopi.vn", "0909999999"));
        assertEquals("0909999999", jdbc.queryForObject("SELECT phone FROM users WHERE id = ?", String.class, alice.getId()));

        realAccountService.upsert(clerkUser("clerk_alice", "Alice", "Cleared", "alice@soopi.vn", null));
        assertEquals("Alice Cleared", jdbc.queryForObject("SELECT full_name FROM users WHERE id = ?", String.class, alice.getId()));
        assertNull(jdbc.queryForObject("SELECT phone FROM users WHERE id = ?", String.class, alice.getId()));

        // After local customization with phone set: Clerk upsert syncs email only
        service.updateProfile("clerk_alice", new UpdateProfileRequest("Nguyễn Thị Alice", "0901234567"));
        realAccountService.upsert(clerkUser("clerk_alice", "Clerk", "Override", "alice-new@soopi.vn", "0988888888"));
        assertEquals("Nguyễn Thị Alice", jdbc.queryForObject("SELECT full_name FROM users WHERE id = ?", String.class, alice.getId()));
        assertEquals("0901234567", jdbc.queryForObject("SELECT phone FROM users WHERE id = ?", String.class, alice.getId()));
        assertEquals("alice-new@soopi.vn", jdbc.queryForObject("SELECT email FROM users WHERE id = ?", String.class, alice.getId()));

        // After local customization clearing phone to NULL: Clerk upsert still keeps phone NULL and syncs email
        service.updateProfile("clerk_alice", new UpdateProfileRequest("Nguyễn Thị Alice", ""));
        realAccountService.upsert(clerkUser("clerk_alice", "Clerk", "Override2", "alice-v2@soopi.vn", "0977777777"));
        assertEquals("Nguyễn Thị Alice", jdbc.queryForObject("SELECT full_name FROM users WHERE id = ?", String.class, alice.getId()));
        assertNull(jdbc.queryForObject("SELECT phone FROM users WHERE id = ?", String.class, alice.getId()));
        assertEquals("alice-v2@soopi.vn", jdbc.queryForObject("SELECT email FROM users WHERE id = ?", String.class, alice.getId()));
    }

    @Test
    void updateProfileRejectsAccountLockedConcurrentlyInDatabase() {
        jdbc.update("UPDATE users SET status = 'LOCKED' WHERE id = ?", alice.getId());
        var ex = assertThrows(BusinessException.class,
                () -> service.updateProfile("clerk_alice", new UpdateProfileRequest("Alice Locked", "0901234567")));
        assertEquals(ErrorCode.AUTH_ACCOUNT_LOCKED, ex.code());
    }

    @Test
    void updateAddressUnsettingDefaultPromotesOtherOrKeepsOnlyDefaultAndEnforcesLimit() {
        var addr1 = service.createAddress("clerk_alice", new AddressRequest(
                "Alice 1", "0901234567", "TP.HCM", "Thủ Đức", "Linh Trung", "1 Võ Văn Ngân", true));
        assertTrue(addr1.isDefault());

        // Only 1 address: unsetting isDefault keeps it default
        var stillDefault = service.updateAddress("clerk_alice", addr1.id(), new AddressRequest(
                "Alice 1", "0901234567", "TP.HCM", "Thủ Đức", "Linh Trung", "1A Võ Văn Ngân", false));
        assertTrue(stillDefault.isDefault());

        // Add second address, then unset default on addr1 -> addr2 automatically becomes default
        var addr2 = service.createAddress("clerk_alice", new AddressRequest(
                "Alice 2", "0987654321", "TP.HCM", "Quận 1", "Bến Nghé", "2 Lê Lợi", false));
        assertFalse(addr2.isDefault());

        var demoted = service.updateAddress("clerk_alice", addr1.id(), new AddressRequest(
                "Alice 1", "0901234567", "TP.HCM", "Thủ Đức", "Linh Trung", "1B Võ Văn Ngân", false));
        assertFalse(demoted.isDefault());
        var list = service.listAddresses("clerk_alice");
        assertEquals(addr2.id(), list.get(0).id());
        assertTrue(list.get(0).isDefault());
        assertFalse(list.get(1).isDefault());

        // Fill up to MAX_ADDRESSES_PER_USER (already have 2), then 21st fails with USER_ADDRESS_LIMIT_EXCEEDED
        for (int i = 3; i <= UserProfileService.MAX_ADDRESSES_PER_USER; i++) {
            service.createAddress("clerk_alice", new AddressRequest(
                    "Alice " + i, "0901234567", "TP.HCM", "Quận 1", "Bến Nghé", i + " Đường ABC", false));
        }
        var limitEx = assertThrows(BusinessException.class, () -> service.createAddress("clerk_alice", new AddressRequest(
                "Alice 21", "0901234567", "TP.HCM", "Quận 1", "Bến Nghé", "21 Đường ABC", false)));
        assertEquals(ErrorCode.USER_ADDRESS_LIMIT_EXCEEDED, limitEx.code());
    }

    private static ClerkUser clerkUser(String id, String first, String last, String email, String phone) {
        return new ClerkUser(
                id,
                first,
                last,
                "email_1",
                List.of(new ClerkUser.EmailAddress("email_1", email)),
                phone == null ? null : "phone_1",
                phone == null ? List.of() : List.of(new ClerkUser.PhoneNumber("phone_1", phone))
        );
    }

    private User insertUser(String clerkId, String name, String email) {
        Long id = jdbc.queryForObject("""
                INSERT INTO users (clerk_user_id, full_name, email, role, status)
                VALUES (?, ?, ?, 'CUSTOMER', 'ACTIVE') RETURNING id
                """, Long.class, clerkId, name, email);
        User u = new User();
        u.setId(id);
        u.setClerkUserId(clerkId);
        u.setFullName(name);
        u.setEmail(email);
        u.setRole(User.Role.CUSTOMER);
        u.setStatus(User.Status.ACTIVE);
        return u;
    }
}
