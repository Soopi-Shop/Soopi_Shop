package vn.soopishop.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import java.util.Optional;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static vn.soopishop.user.AdminUserDtos.*;

@ExtendWith(MockitoExtension.class)
class AdminUserServiceTest {
    @Mock AdminUserRepository repository;
    AdminUserService service;

    @BeforeEach void setup() { service = new AdminUserService(repository); }

    private Account account(long id, User.Role role, User.Status status) {
        return new Account(id, "user_" + id, "User " + id, id + "@example.com", null, role, status, null, null, null);
    }
    private void actor() {
        when(repository.findActor("user_1")).thenReturn(Optional.of(account(1, User.Role.ADMIN, User.Status.ACTIVE)));
    }
    private void expect(ErrorCode code, Runnable operation) {
        assertEquals(code, assertThrows(BusinessException.class, operation::run).code());
        verify(repository, never()).update(anyLong(), any(), any());
    }

    @Test void changingRolePreservesStatusAndLocksBeforeCheckingActor() {
        actor();
        when(repository.findById(2)).thenReturn(Optional.of(account(2, User.Role.CUSTOMER, User.Status.LOCKED)));
        service.changeRole("user_1", 2, User.Role.STAFF);
        var ordered = inOrder(repository);
        ordered.verify(repository).lockAdministration();
        ordered.verify(repository).findActor("user_1");
        ordered.verify(repository).findById(2);
        ordered.verify(repository).update(2, User.Role.STAFF, User.Status.LOCKED);
    }

    @Test void unlockingPreservesRole() {
        actor();
        when(repository.findById(2)).thenReturn(Optional.of(account(2, User.Role.STAFF, User.Status.LOCKED)));
        service.changeStatus("user_1", 2, User.Status.ACTIVE);
        verify(repository).update(2, User.Role.STAFF, User.Status.ACTIVE);
    }

    @Test void cannotLockSelf() {
        actor();
        when(repository.findById(1)).thenReturn(Optional.of(account(1, User.Role.ADMIN, User.Status.ACTIVE)));
        expect(ErrorCode.USER_SELF_LOCK_NOT_ALLOWED, () -> service.changeStatus("user_1", 1, User.Status.LOCKED));
    }

    @Test void cannotDemoteLastActiveAdmin() {
        actor();
        when(repository.findById(1)).thenReturn(Optional.of(account(1, User.Role.ADMIN, User.Status.ACTIVE)));
        when(repository.countActiveAdmins()).thenReturn(1L);
        expect(ErrorCode.USER_LAST_ADMIN_REQUIRED, () -> service.changeRole("user_1", 1, User.Role.CUSTOMER));
    }

    @Test void cannotLockLastActiveAdmin() {
        actor();
        when(repository.findById(2)).thenReturn(Optional.of(account(2, User.Role.ADMIN, User.Status.ACTIVE)));
        when(repository.countActiveAdmins()).thenReturn(1L);
        expect(ErrorCode.USER_LAST_ADMIN_REQUIRED, () -> service.changeStatus("user_1", 2, User.Status.LOCKED));
    }

    @Test void mayDemoteSelfWhenAnotherAdminExists() {
        actor();
        when(repository.findById(1)).thenReturn(Optional.of(account(1, User.Role.ADMIN, User.Status.ACTIVE)));
        when(repository.countActiveAdmins()).thenReturn(2L);
        service.changeRole("user_1", 1, User.Role.CUSTOMER);
        verify(repository).update(1, User.Role.CUSTOMER, User.Status.ACTIVE);
    }

    @Test void mayLockAnotherAdminWhenAnotherAdminExists() {
        actor();
        when(repository.findById(2)).thenReturn(Optional.of(account(2, User.Role.ADMIN, User.Status.ACTIVE)));
        when(repository.countActiveAdmins()).thenReturn(2L);
        service.changeStatus("user_1", 2, User.Status.LOCKED);
        verify(repository).update(2, User.Role.ADMIN, User.Status.LOCKED);
    }

    @Test void missingTargetReturns404() {
        actor();
        expect(ErrorCode.USER_NOT_FOUND, () -> service.changeRole("user_1", 99, User.Role.STAFF));
    }

    @Test void actorDemotedDuringRequestCannotMutate() {
        when(repository.findActor("user_1")).thenReturn(Optional.of(account(1, User.Role.STAFF, User.Status.ACTIVE)));
        expect(ErrorCode.AUTH_FORBIDDEN, () -> service.changeRole("user_1", 2, User.Role.ADMIN));
    }

    @Test void actorLockedDuringRequestCannotMutate() {
        when(repository.findActor("user_1")).thenReturn(Optional.of(account(1, User.Role.ADMIN, User.Status.LOCKED)));
        expect(ErrorCode.AUTH_ACCOUNT_LOCKED, () -> service.changeStatus("user_1", 2, User.Status.ACTIVE));
    }

    @Test void missingActorCannotMutate() {
        expect(ErrorCode.AUTH_FORBIDDEN, () -> service.changeRole("user_missing", 2, User.Role.ADMIN));
    }

    @Test void deletedAccountCannotBeUnlockedOrGrantedRoles() {
        actor();
        Account deleted = new Account(2, "user_2", "Deleted", "deleted@example.com", null,
                User.Role.CUSTOMER, User.Status.LOCKED, null, null, java.time.OffsetDateTime.now());
        when(repository.findById(2)).thenReturn(Optional.of(deleted));
        expect(ErrorCode.USER_DELETED_ON_CLERK, () -> service.changeStatus("user_1", 2, User.Status.ACTIVE));
        expect(ErrorCode.USER_DELETED_ON_CLERK, () -> service.changeRole("user_1", 2, User.Role.ADMIN));
    }

    @Test void repeatedChangeIsIdempotent() {
        actor();
        Account target = account(2, User.Role.CUSTOMER, User.Status.ACTIVE);
        when(repository.findById(2)).thenReturn(Optional.of(target));
        assertSame(target, service.changeStatus("user_1", 2, User.Status.ACTIVE));
        verify(repository, never()).update(anyLong(), any(), any());
    }

    @Test void validatesPaginationAndSearchLength() {
        expect(ErrorCode.VALIDATION_ERROR, () -> service.list("", null, null, -1, 20));
        expect(ErrorCode.VALIDATION_ERROR, () -> service.list("", null, null, 0, 0));
        expect(ErrorCode.VALIDATION_ERROR, () -> service.list("", null, null, 0, 101));
        expect(ErrorCode.VALIDATION_ERROR, () -> service.list("a".repeat(151), null, null, 0, 20));
        verifyNoInteractions(repository);
    }

    @Test void forwardsTrimmedSearchAndFilters() {
        service.list("  An  ", User.Role.STAFF, User.Status.LOCKED, 2, 10);
        verify(repository).search("An", User.Role.STAFF, User.Status.LOCKED, 2, 10);
    }
}
