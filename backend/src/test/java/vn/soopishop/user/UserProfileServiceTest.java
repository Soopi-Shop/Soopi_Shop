package vn.soopishop.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.user.UserController.MeResponse;
import vn.soopishop.user.UserProfileDtos.AddressRequest;
import vn.soopishop.user.UserProfileDtos.AddressResponse;
import vn.soopishop.user.UserProfileDtos.UpdateProfileRequest;

import java.time.OffsetDateTime;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class UserProfileServiceTest {

    @Mock UserAccountService accounts;
    @Mock UserAddressRepository repository;

    UserProfileService service;
    User customer;

    @BeforeEach
    void setUp() {
        service = new UserProfileService(accounts, repository);
        customer = new User();
        customer.setId(10L);
        customer.setClerkUserId("user_cust");
        customer.setFullName("Nguyen Van A");
        customer.setEmail("a@example.com");
        customer.setRole(User.Role.CUSTOMER);
        customer.setStatus(User.Status.ACTIVE);
        lenient().when(repository.lockUser(10L)).thenReturn(
                Optional.of(new UserAddressRepository.UserLockState(User.Role.CUSTOMER, User.Status.ACTIVE)));
    }

    @Test
    void updateProfileNormalizesPhoneAllowsClearingAndDoesNotMutateJpaEntity() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        when(repository.updateProfile(10L, "Tran Van B", "0901234567")).thenReturn(Optional.of(
                new MeResponse(10L, "user_cust", "Tran Van B", "a@example.com", "0901234567",
                        User.Role.CUSTOMER, User.Status.ACTIVE)));
        when(repository.updateProfile(10L, "Tran Van B", null)).thenReturn(Optional.of(
                new MeResponse(10L, "user_cust", "Tran Van B", "a@example.com", null,
                        User.Role.CUSTOMER, User.Status.ACTIVE)));

        var updated = service.updateProfile("user_cust", new UpdateProfileRequest("  Tran Van B  ", "090 123-4567"));
        assertEquals("Tran Van B", updated.fullName());
        assertEquals("0901234567", updated.phone());
        // Managed JPA entity must stay untouched so Hibernate dirty checking cannot overwrite role/status.
        assertEquals("Nguyen Van A", customer.getFullName());
        assertNull(customer.getPhone());
        verify(repository).updateProfile(10L, "Tran Van B", "0901234567");

        var cleared = service.updateProfile("user_cust", new UpdateProfileRequest("Tran Van B", "   "));
        assertNull(cleared.phone());
        verify(repository).updateProfile(10L, "Tran Van B", null);
    }

    @Test
    void updateProfilePreservesUnchangedForeignPhoneFromClerkWhenEditingName() {
        customer.setPhone("+14155552671");
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        when(repository.updateProfile(10L, "New Name", "+14155552671")).thenReturn(Optional.of(
                new MeResponse(10L, "user_cust", "New Name", "a@example.com", "+14155552671",
                        User.Role.CUSTOMER, User.Status.ACTIVE)));

        var updated = service.updateProfile("user_cust", new UpdateProfileRequest("New Name", "+14155552671"));
        assertEquals("New Name", updated.fullName());
        assertEquals("+14155552671", updated.phone());
        verify(repository).updateProfile(10L, "New Name", "+14155552671");
    }

    @Test
    void updateProfileRejectsLockedOrConcurrentlyLockedAccount() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        when(repository.updateProfile(10L, "Tran Van B", "0901234567")).thenReturn(Optional.empty());

        var concurrentLock = assertThrows(BusinessException.class,
                () -> service.updateProfile("user_cust", new UpdateProfileRequest("Tran Van B", "0901234567")));
        assertEquals(ErrorCode.AUTH_ACCOUNT_LOCKED, concurrentLock.code());

        customer.setStatus(User.Status.LOCKED);
        var alreadyLocked = assertThrows(BusinessException.class,
                () -> service.updateProfile("user_cust", new UpdateProfileRequest("Tran Van B", "0901234567")));
        assertEquals(ErrorCode.AUTH_ACCOUNT_LOCKED, alreadyLocked.code());
    }

    @Test
    void addressBookEnforcesActiveCustomerDefenseInDepth() {
        customer.setStatus(User.Status.LOCKED);
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        var lockedEx = assertThrows(BusinessException.class, () -> service.listAddresses("user_cust"));
        assertEquals(ErrorCode.AUTH_ACCOUNT_LOCKED, lockedEx.code());

        customer.setStatus(User.Status.ACTIVE);
        customer.setRole(User.Role.STAFF);
        var forbiddenEx = assertThrows(BusinessException.class, () -> service.listAddresses("user_cust"));
        assertEquals(ErrorCode.AUTH_FORBIDDEN, forbiddenEx.code());
    }

    @Test
    void updateProfileRejectsInvalidPhoneOrBlankName() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        var badPhone = assertThrows(BusinessException.class,
                () -> service.updateProfile("user_cust", new UpdateProfileRequest("Tran Van B", "12345")));
        assertEquals(ErrorCode.VALIDATION_ERROR, badPhone.code());

        var blankName = assertThrows(BusinessException.class,
                () -> service.updateProfile("user_cust", new UpdateProfileRequest("   ", "0901234567")));
        assertEquals(ErrorCode.VALIDATION_ERROR, blankName.code());
        verify(repository, never()).updateProfile(anyLong(), anyString(), anyString());
    }

    @Test
    void createAddressRejectsWhenAtLimit() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        when(repository.countByUserId(10L)).thenReturn((long) UserProfileService.MAX_ADDRESSES_PER_USER);

        var ex = assertThrows(BusinessException.class, () -> service.createAddress("user_cust", new AddressRequest(
                "Nguyen Van A", "0901234567", "TP.HCM", "Thủ Đức", "Linh Trung", "123 Võ Văn Ngân", false)));
        assertEquals(ErrorCode.USER_ADDRESS_LIMIT_EXCEEDED, ex.code());
    }

    @Test
    void updateAddressWithNullIsDefaultPreservesExistingDefaultFlag() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        when(repository.findByIdAndUserId(1L, 10L)).thenReturn(Optional.of(addr(1L, true)));
        when(repository.update(eq(1L), eq(10L), eq("Nguyen Van A"), eq("0901234567"),
                eq("TP.HCM"), eq("Thủ Đức"), eq("Linh Trung"), eq("456 Mới"), eq(true)))
                .thenReturn(Optional.of(addr(1L, true)));

        var updated = service.updateAddress("user_cust", 1L, new AddressRequest(
                "Nguyen Van A", "0901234567", "TP.HCM", "Thủ Đức", "Linh Trung", "456 Mới", null));
        assertTrue(updated.isDefault());
    }

    @Test
    void createFirstAddressAutomaticallySetsDefault() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        when(repository.countByUserId(10L)).thenReturn(0L);
        AddressResponse saved = addr(1L, true);
        when(repository.insert(eq(10L), eq("Nguyen Van A"), eq("+84901234567"),
                eq("TP.HCM"), eq("Thủ Đức"), eq("Linh Trung"), eq("123 Võ Văn Ngân"), eq(true)))
                .thenReturn(saved);

        AddressResponse result = service.createAddress("user_cust", new AddressRequest(
                " Nguyen Van A ", "+84 901.234.567", "TP.HCM", "Thủ Đức", "Linh Trung", "123 Võ Văn Ngân", false));
        assertTrue(result.isDefault());
        verify(repository, never()).clearDefault(10L);
    }

    @Test
    void createSecondDefaultAddressClearsPreviousDefaultFirst() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        when(repository.countByUserId(10L)).thenReturn(1L);
        when(repository.insert(anyLong(), anyString(), anyString(), anyString(), anyString(), anyString(), anyString(), anyBoolean()))
                .thenReturn(addr(2L, true));

        service.createAddress("user_cust", new AddressRequest(
                "Nguyen Van B", "0987654321", "Hà Nội", "Cầu Giấy", "Dịch Vọng", "10 Xuân Thủy", true));

        verify(repository).clearDefault(10L);
        verify(repository).insert(10L, "Nguyen Van B", "0987654321", "Hà Nội", "Cầu Giấy", "Dịch Vọng", "10 Xuân Thủy", true);
    }

    @Test
    void updateAddressBelongingToAnotherUserReturnsNotFound() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        when(repository.findByIdAndUserId(99L, 10L)).thenReturn(Optional.empty());

        var ex = assertThrows(BusinessException.class, () -> service.updateAddress("user_cust", 99L, new AddressRequest(
                "Nguyen Van B", "0987654321", "Hà Nội", "Cầu Giấy", "Dịch Vọng", "10 Xuân Thủy", false)));
        assertEquals(ErrorCode.USER_ADDRESS_NOT_FOUND, ex.code());
    }

    @Test
    void deleteDefaultAddressPromotesLatestRemainingAddress() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        when(repository.findByIdAndUserId(1L, 10L)).thenReturn(Optional.of(addr(1L, true)));
        when(repository.delete(1L, 10L)).thenReturn(1);
        when(repository.findLatestAddressIdExcluding(10L, null)).thenReturn(Optional.of(2L));

        service.deleteAddress("user_cust", 1L);

        verify(repository).delete(1L, 10L);
        verify(repository).markDefault(2L, 10L);
    }

    @Test
    void setDefaultAddressClearsOldDefaultAndMarksTarget() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        when(repository.findByIdAndUserId(2L, 10L)).thenReturn(Optional.of(addr(2L, false)));
        when(repository.markDefault(2L, 10L)).thenReturn(Optional.of(addr(2L, true)));

        AddressResponse result = service.setDefaultAddress("user_cust", 2L);
        assertTrue(result.isDefault());
        verify(repository).clearDefault(10L);
        verify(repository).markDefault(2L, 10L);
    }

    @Test
    void profileAndAddressFieldLengthAndPhoneBoundaries() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);

        String maxName = "A".repeat(150);
        String overName = "A".repeat(151);
        when(repository.updateProfile(10L, maxName, "0321234567")).thenReturn(Optional.of(
                new MeResponse(10L, "user_cust", maxName, "a@example.com", "0321234567",
                        User.Role.CUSTOMER, User.Status.ACTIVE)));
        assertEquals(maxName, service.updateProfile("user_cust", new UpdateProfileRequest(maxName, "0321234567")).fullName());
        assertEquals(ErrorCode.VALIDATION_ERROR, assertThrows(BusinessException.class,
                () -> service.updateProfile("user_cust", new UpdateProfileRequest(overName, "0321234567"))).code());

        // Invalid VN mobile prefixes/lengths
        for (String badPhone : new String[]{"0281234567", "090123456", "09012345678"}) {
            assertEquals(ErrorCode.VALIDATION_ERROR, assertThrows(BusinessException.class,
                    () -> service.updateProfile("user_cust", new UpdateProfileRequest("Nguyen Van A", badPhone))).code());
        }

        // Street address max 255 vs 256
        String maxStreet = "S".repeat(255);
        String overStreet = "S".repeat(256);
        when(repository.countByUserId(10L)).thenReturn((long) (UserProfileService.MAX_ADDRESSES_PER_USER - 1));
        when(repository.insert(10L, "Nguyen Van A", "0901234567", "TP.HCM", "Thủ Đức", "Linh Trung", maxStreet, false))
                .thenReturn(addr(20L, false));
        assertEquals(20L, service.createAddress("user_cust", new AddressRequest(
                "Nguyen Van A", "0901234567", "TP.HCM", "Thủ Đức", "Linh Trung", maxStreet, false)).id());

        assertEquals(ErrorCode.VALIDATION_ERROR, assertThrows(BusinessException.class,
                () -> service.createAddress("user_cust", new AddressRequest(
                        "Nguyen Van A", "0901234567", "TP.HCM", "Thủ Đức", "Linh Trung", overStreet, false))).code());
    }

    @Test
    void unsettingDefaultOnOnlyAddressKeepsItDefault() {
        when(accounts.loadOrProvision("user_cust")).thenReturn(customer);
        when(repository.findByIdAndUserId(1L, 10L)).thenReturn(Optional.of(addr(1L, true)));
        when(repository.findLatestAddressIdExcluding(10L, 1L)).thenReturn(Optional.empty());
        when(repository.update(1L, 10L, "Nguyen Van A", "0901234567",
                "TP.HCM", "Thủ Đức", "Linh Trung", "123 Võ Văn Ngân", true))
                .thenReturn(Optional.of(addr(1L, true)));

        AddressResponse updated = service.updateAddress("user_cust", 1L, new AddressRequest(
                "Nguyen Van A", "0901234567", "TP.HCM", "Thủ Đức", "Linh Trung", "123 Võ Văn Ngân", false));
        assertTrue(updated.isDefault());
        verify(repository).update(1L, 10L, "Nguyen Van A", "0901234567",
                "TP.HCM", "Thủ Đức", "Linh Trung", "123 Võ Văn Ngân", true);
    }

    private static AddressResponse addr(long id, boolean isDefault) {
        OffsetDateTime now = OffsetDateTime.now();
        return new AddressResponse(id, "Nguyen Van A", "0901234567",
                "TP.HCM", "Thủ Đức", "Linh Trung", "123 Võ Văn Ngân", isDefault, now, now);
    }
}
