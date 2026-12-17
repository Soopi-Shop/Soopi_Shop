package vn.soopishop.user;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.user.UserController.MeResponse;
import vn.soopishop.user.UserProfileDtos.AddressRequest;
import vn.soopishop.user.UserProfileDtos.AddressResponse;
import vn.soopishop.user.UserProfileDtos.UpdateProfileRequest;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * Customer profile and shipping address book operations (N1-36 / FR-AUTH-03).
 * Every query is scoped strictly to the authenticated user resolved from JWT subject.
 */
@Service
public class UserProfileService {

    public static final int MAX_ADDRESSES_PER_USER = 20;

    private final UserAccountService accounts;
    private final UserAddressRepository repository;

    public UserProfileService(UserAccountService accounts, UserAddressRepository repository) {
        this.accounts = accounts;
        this.repository = repository;
    }

    /**
     * Updates only full_name/phone via targeted JDBC SQL without mutating the JPA-managed User entity,
     * so Hibernate dirty checking can never overwrite concurrent Admin role/status changes.
     */
    @Transactional
    public MeResponse updateProfile(String clerkUserId, UpdateProfileRequest request) {
        String fullName = UserProfileDtos.normalizeRequiredText(request.fullName(), "fullName", "Họ tên", 150);

        User user = accounts.loadOrProvision(clerkUserId);
        if (user.getStatus() == User.Status.LOCKED) {
            throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        }
        String rawPhone = request.phone() == null ? null : request.phone().trim();
        String phone;
        if (rawPhone != null && !rawPhone.isEmpty() && Objects.equals(rawPhone, user.getPhone())) {
            // Preserve unchanged legacy/foreign phone synced from Clerk when user is only editing fullName.
            phone = rawPhone;
        } else {
            phone = UserProfileDtos.normalizePhone(request.phone(), "phone", false);
        }

        return repository.updateProfile(user.getId(), fullName, phone)
                .orElseThrow(() -> new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED));
    }

    @Transactional
    public List<AddressResponse> listAddresses(String clerkUserId) {
        User user = requireActiveCustomer(clerkUserId);
        return repository.findByUserId(user.getId());
    }

    @Transactional
    public AddressResponse createAddress(String clerkUserId, AddressRequest request) {
        NormalizedAddress normalized = normalizeAddress(request);
        User user = lockActiveCustomer(clerkUserId);

        long existingCount = repository.countByUserId(user.getId());
        if (existingCount >= MAX_ADDRESSES_PER_USER) {
            throw new BusinessException(ErrorCode.USER_ADDRESS_LIMIT_EXCEEDED, null,
                    Map.of("maxAddresses", MAX_ADDRESSES_PER_USER));
        }
        boolean makeDefault = existingCount == 0 || request.defaultSelected();
        if (makeDefault && existingCount > 0) {
            repository.clearDefault(user.getId());
        }
        return repository.insert(
                user.getId(),
                normalized.recipientName(),
                normalized.recipientPhone(),
                normalized.province(),
                normalized.district(),
                normalized.ward(),
                normalized.streetAddress(),
                makeDefault
        );
    }

    @Transactional
    public AddressResponse updateAddress(String clerkUserId, long addressId, AddressRequest request) {
        NormalizedAddress normalized = normalizeAddress(request);
        User user = lockActiveCustomer(clerkUserId);

        AddressResponse existing = repository.findByIdAndUserId(addressId, user.getId())
                .orElseThrow(() -> new BusinessException(ErrorCode.USER_ADDRESS_NOT_FOUND));

        // Omitting isDefault (null) in PUT preserves the existing default flag instead of clearing it.
        boolean wantDefault = request.isDefault() != null ? request.isDefault() : existing.isDefault();
        boolean finalDefault;
        Optional<Long> replacementDefaultId = Optional.empty();

        if (wantDefault) {
            if (!existing.isDefault()) {
                repository.clearDefault(user.getId());
            }
            finalDefault = true;
        } else if (existing.isDefault()) {
            // Keep at least one default address whenever the customer has saved addresses.
            replacementDefaultId = repository.findLatestAddressIdExcluding(user.getId(), addressId);
            finalDefault = replacementDefaultId.isEmpty();
        } else {
            finalDefault = false;
        }

        AddressResponse updated = repository.update(
                addressId,
                user.getId(),
                normalized.recipientName(),
                normalized.recipientPhone(),
                normalized.province(),
                normalized.district(),
                normalized.ward(),
                normalized.streetAddress(),
                finalDefault
        ).orElseThrow(() -> new BusinessException(ErrorCode.USER_ADDRESS_NOT_FOUND));

        if (replacementDefaultId.isPresent()) {
            repository.markDefault(replacementDefaultId.get(), user.getId());
        }
        return updated;
    }

    @Transactional
    public AddressResponse setDefaultAddress(String clerkUserId, long addressId) {
        User user = lockActiveCustomer(clerkUserId);

        AddressResponse existing = repository.findByIdAndUserId(addressId, user.getId())
                .orElseThrow(() -> new BusinessException(ErrorCode.USER_ADDRESS_NOT_FOUND));
        if (existing.isDefault()) {
            return existing;
        }
        repository.clearDefault(user.getId());
        return repository.markDefault(addressId, user.getId())
                .orElseThrow(() -> new BusinessException(ErrorCode.USER_ADDRESS_NOT_FOUND));
    }

    @Transactional
    public void deleteAddress(String clerkUserId, long addressId) {
        User user = lockActiveCustomer(clerkUserId);

        AddressResponse existing = repository.findByIdAndUserId(addressId, user.getId())
                .orElseThrow(() -> new BusinessException(ErrorCode.USER_ADDRESS_NOT_FOUND));

        int deleted = repository.delete(addressId, user.getId());
        if (deleted == 0) {
            throw new BusinessException(ErrorCode.USER_ADDRESS_NOT_FOUND);
        }
        if (existing.isDefault()) {
            repository.findLatestAddressIdExcluding(user.getId(), null)
                    .ifPresent(nextId -> repository.markDefault(nextId, user.getId()));
        }
    }

    private User lockActiveCustomer(String clerkUserId) {
        User user = requireActiveCustomer(clerkUserId);
        var locked = repository.lockUser(user.getId())
                .orElseThrow(() -> new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED));
        if (locked.status() == User.Status.LOCKED) {
            throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        }
        if (locked.role() != User.Role.CUSTOMER) {
            throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        }
        return user;
    }

    private User requireActiveCustomer(String clerkUserId) {
        User user = accounts.loadOrProvision(clerkUserId);
        if (user.getStatus() == User.Status.LOCKED) {
            throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        }
        if (user.getRole() != User.Role.CUSTOMER) {
            throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        }
        return user;
    }

    private record NormalizedAddress(
            String recipientName,
            String recipientPhone,
            String province,
            String district,
            String ward,
            String streetAddress
    ) {}

    private static NormalizedAddress normalizeAddress(AddressRequest request) {
        return new NormalizedAddress(
                UserProfileDtos.normalizeRequiredText(request.recipientName(), "recipientName", "Tên người nhận", 150),
                UserProfileDtos.normalizePhone(request.recipientPhone(), "recipientPhone", true),
                UserProfileDtos.normalizeRequiredText(request.province(), "province", "Tỉnh/Thành phố", 100),
                UserProfileDtos.normalizeRequiredText(request.district(), "district", "Quận/Huyện", 100),
                UserProfileDtos.normalizeRequiredText(request.ward(), "ward", "Phường/Xã", 100),
                UserProfileDtos.normalizeRequiredText(request.streetAddress(), "streetAddress", "Địa chỉ cụ thể", 255)
        );
    }
}
