import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';
import {
  MAX_ADDRESSES_PER_USER,
  createMyAddress,
  deleteMyAddress,
  fetchMyAddresses,
  fetchMyProfile,
  setDefaultMyAddress,
  updateMyAddress,
  updateMyProfile,
  userProfileError,
  validateAddressForm,
  validateProfileForm,
} from '../lib/userProfile';
import type { AddressInput, UserAddress } from '../lib/userProfile';

const fieldClass = 'w-full rounded border border-gray-300 bg-white px-3 py-2 text-gray-900';
const buttonClass = 'rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50';
const primaryButtonClass = 'rounded bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50';

const emptyAddressForm: AddressInput = {
  recipientName: '',
  recipientPhone: '',
  province: '',
  district: '',
  ward: '',
  streetAddress: '',
  isDefault: false,
};

/** N1-36 / FR-AUTH-03: Customer personal profile and shipping address book. */
export function AccountProfile() {
  const { getToken, isLoaded, isSignedIn, role, currentUserId, profileError } = useAuthContext();
  const queryClient = useQueryClient();

  const canLoadProfile = isLoaded && isSignedIn && !profileError;
  const isCustomer = role === 'CUSTOMER';

  const profileQuery = useQuery({
    queryKey: ['user-profile', currentUserId],
    queryFn: ({ signal }) => fetchMyProfile(getToken, signal),
    enabled: canLoadProfile,
    retry: false,
  });

  const addressesQuery = useQuery({
    queryKey: ['user-addresses', currentUserId],
    queryFn: ({ signal }) => fetchMyAddresses(getToken, signal),
    enabled: canLoadProfile && isCustomer,
    retry: false,
  });

  const [fullNameDraft, setFullNameDraft] = useState<string | null>(null);
  const [phoneDraft, setPhoneDraft] = useState<string | null>(null);
  const [profileValidationError, setProfileValidationError] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<number | null>(null);
  const [addressForm, setAddressForm] = useState<AddressInput>(emptyAddressForm);
  const [addressValidationError, setAddressValidationError] = useState<string | null>(null);
  const [addressNotice, setAddressNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const fullName = fullNameDraft ?? profileQuery.data?.fullName ?? '';
  const phone = phoneDraft ?? profileQuery.data?.phone ?? '';

  const invalidateAddresses = () => {
    void queryClient.invalidateQueries({ queryKey: ['user-addresses', currentUserId] });
    void queryClient.invalidateQueries({ queryKey: ['checkout-context', currentUserId] });
  };

  const saveProfileMutation = useMutation({
    mutationFn: ({ input, currentServerPhone }: { input: { fullName: string; phone: string }; currentServerPhone?: string | null }) =>
      updateMyProfile(getToken, input, currentServerPhone),
    onSuccess: updated => {
      queryClient.setQueryData(['user-profile', currentUserId], updated);
      setFullNameDraft(null);
      setPhoneDraft(null);
      setProfileValidationError(null);
      setProfileNotice('Đã cập nhật hồ sơ cá nhân.');
    },
    onError: () => {
      setProfileNotice(null);
    },
  });

  const saveAddressMutation = useMutation({
    mutationFn: ({ addressId, input }: { addressId: number | null; input: AddressInput }) =>
      addressId !== null
        ? updateMyAddress(getToken, addressId, input)
        : createMyAddress(getToken, input),
    onSuccess: (_, variables) => {
      invalidateAddresses();
      setShowAddressForm(false);
      setEditingAddressId(null);
      setAddressForm(emptyAddressForm);
      setAddressValidationError(null);
      setAddressNotice(variables.addressId !== null ? 'Đã cập nhật địa chỉ giao hàng.' : 'Đã thêm địa chỉ giao hàng mới.');
    },
    onError: () => {
      setAddressNotice(null);
    },
  });

  const setDefaultMutation = useMutation({
    mutationFn: (addressId: number) => setDefaultMyAddress(getToken, addressId),
    onSuccess: () => {
      invalidateAddresses();
      setAddressNotice('Đã cập nhật địa chỉ giao hàng mặc định.');
    },
    onError: () => {
      setAddressNotice(null);
    },
  });

  const deleteAddressMutation = useMutation({
    mutationFn: (addressId: number) => deleteMyAddress(getToken, addressId),
    onSuccess: (_, deletedId) => {
      invalidateAddresses();
      setConfirmDeleteId(null);
      if (editingAddressId === deletedId) {
        setShowAddressForm(false);
        setEditingAddressId(null);
        setAddressForm(emptyAddressForm);
        setAddressValidationError(null);
        saveAddressMutation.reset();
      }
      setAddressNotice('Đã xóa địa chỉ giao hàng.');
    },
    onError: () => {
      setAddressNotice(null);
    },
  });

  const addressActionPending = saveAddressMutation.isPending || setDefaultMutation.isPending || deleteAddressMutation.isPending;

  const handleProfileSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saveProfileMutation.isPending) return;
    setProfileNotice(null);
    const input = { fullName, phone };
    const currentServerPhone = profileQuery.data?.phone;
    const err = validateProfileForm(input, currentServerPhone);
    if (err) {
      saveProfileMutation.reset();
      setProfileValidationError(err);
      return;
    }
    setProfileValidationError(null);
    saveProfileMutation.mutate({ input, currentServerPhone });
  };

  const openCreateAddress = () => {
    if (addressActionPending) return;
    saveAddressMutation.reset();
    setEditingAddressId(null);
    setAddressForm({
      ...emptyAddressForm,
      recipientName: profileQuery.data?.fullName ?? '',
      recipientPhone: profileQuery.data?.phone ?? '',
      isDefault: (addressesQuery.data?.length ?? 0) === 0,
    });
    setAddressValidationError(null);
    setAddressNotice(null);
    setShowAddressForm(true);
  };

  const openEditAddress = (address: UserAddress) => {
    if (addressActionPending) return;
    saveAddressMutation.reset();
    setEditingAddressId(address.id);
    setAddressForm({
      recipientName: address.recipientName,
      recipientPhone: address.recipientPhone,
      province: address.province,
      district: address.district,
      ward: address.ward,
      streetAddress: address.streetAddress,
      isDefault: address.isDefault,
    });
    setAddressValidationError(null);
    setAddressNotice(null);
    setShowAddressForm(true);
  };

  const handleAddressSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saveAddressMutation.isPending) return;
    setAddressNotice(null);
    const isFirst = editingAddressId === null && (addressesQuery.data?.length ?? 0) === 0;
    const payload: AddressInput = isFirst ? { ...addressForm, isDefault: true } : { ...addressForm };
    const err = validateAddressForm(payload);
    if (err) {
      saveAddressMutation.reset();
      setAddressValidationError(err);
      return;
    }
    setDefaultMutation.reset();
    deleteAddressMutation.reset();
    setAddressValidationError(null);
    saveAddressMutation.mutate({ addressId: editingAddressId, input: payload });
  };

  if (!isLoaded) return <p role="status">Đang kiểm tra phiên đăng nhập...</p>;
  if (!isSignedIn) {
    return (
      <section className="mx-auto max-w-3xl space-y-3 rounded-lg bg-white p-6 text-left text-gray-900">
        <h1 className="m-0! text-2xl! font-bold! text-gray-900!">Hồ sơ cá nhân &amp; Sổ địa chỉ</h1>
        <p role="status">Vui lòng đăng nhập bằng nút trên thanh điều hướng để quản lý hồ sơ và sổ địa chỉ.</p>
      </section>
    );
  }
  if (profileError) return <p role="alert">{profileError}</p>;

  const editingAddress = editingAddressId !== null
    ? addressesQuery.data?.find(a => a.id === editingAddressId) ?? null
    : null;
  const isFirstAddress = editingAddressId === null && (addressesQuery.data?.length ?? 0) === 0;
  const isOnlyDefault = Boolean(editingAddress?.isDefault && (addressesQuery.data?.length ?? 0) <= 1);
  const atAddressLimit = (addressesQuery.data?.length ?? 0) >= MAX_ADDRESSES_PER_USER;

  return (
    <section className="mx-auto max-w-4xl space-y-6 text-left text-gray-900">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="m-0! text-2xl! font-bold! text-gray-900!">Hồ sơ cá nhân &amp; Sổ địa chỉ</h1>
          <p className="text-sm text-gray-600">
            Cập nhật thông tin liên hệ và địa chỉ giao hàng mặc định cho bước thanh toán nhanh.
          </p>
        </div>
        {isCustomer && (
          <Link to="/checkout" className={buttonClass}>
            Đi tới thanh toán
          </Link>
        )}
      </header>

      {/* Section 1: Personal Profile */}
      <div className="space-y-4 rounded-lg border border-gray-200 bg-white p-5">
        <h2 className="m-0! text-lg! font-semibold! text-gray-900!">Thông tin cá nhân</h2>
        {profileQuery.isPending && <p role="status">Đang tải hồ sơ cá nhân...</p>}
        {profileQuery.isError && (
          <div role="alert" className="space-y-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <p>{userProfileError(profileQuery.error)}</p>
            <button type="button" className={buttonClass} onClick={() => { void profileQuery.refetch(); }}>
              Thử lại
            </button>
          </div>
        )}
        {profileQuery.data && (
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleProfileSubmit} noValidate>
            <label className="space-y-1">
              <span className="text-sm font-medium">Email (đồng bộ từ tài khoản)</span>
              <input className={`${fieldClass} bg-gray-100! text-gray-600!`} value={profileQuery.data.email} disabled />
            </label>
            <label className="space-y-1">
              <span className="text-sm font-medium">Vai trò</span>
              <input className={`${fieldClass} bg-gray-100! text-gray-600!`} value={profileQuery.data.role} disabled />
            </label>
            <label className="space-y-1">
              <span className="text-sm font-medium">Họ và tên *</span>
              <input
                aria-label="Họ và tên"
                className={fieldClass}
                maxLength={150}
                required
                value={fullName}
                onChange={e => setFullNameDraft(e.target.value)}
              />
            </label>
            <label className="space-y-1">
              <span className="text-sm font-medium">Số điện thoại</span>
              <input
                aria-label="Số điện thoại"
                className={fieldClass}
                maxLength={20}
                placeholder="VD: 0901234567"
                value={phone}
                onChange={e => setPhoneDraft(e.target.value)}
              />
            </label>
            <div className="space-y-2 sm:col-span-2">
              {profileValidationError ? (
                <p role="alert" className="text-sm text-red-700">{profileValidationError}</p>
              ) : saveProfileMutation.isError ? (
                <p role="alert" className="text-sm text-red-700">{userProfileError(saveProfileMutation.error)}</p>
              ) : null}
              {profileNotice && (
                <p role="status" className="text-sm text-green-700">{profileNotice}</p>
              )}
              <button type="submit" className={primaryButtonClass} disabled={saveProfileMutation.isPending}>
                {saveProfileMutation.isPending ? 'Đang lưu...' : 'Lưu hồ sơ'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Section 2: Customer Address Book */}
      <div className="space-y-4 rounded-lg border border-gray-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0! text-lg! font-semibold! text-gray-900!">Sổ địa chỉ giao hàng</h2>
          {isCustomer && !showAddressForm && (
            <button
              type="button"
              className={primaryButtonClass}
              disabled={atAddressLimit || addressActionPending}
              title={atAddressLimit ? `Tối đa ${MAX_ADDRESSES_PER_USER} địa chỉ` : undefined}
              onClick={openCreateAddress}
            >
              + Thêm địa chỉ mới
            </button>
          )}
        </div>
        {isCustomer && atAddressLimit && (
          <p className="text-xs text-amber-800">
            Bạn đã đạt giới hạn tối đa {MAX_ADDRESSES_PER_USER} địa chỉ giao hàng. Hãy xóa bớt trước khi thêm mới.
          </p>
        )}

        {!isCustomer && (
          <p className="text-sm text-gray-600">
            Sổ địa chỉ giao hàng chỉ áp dụng cho tài khoản khách hàng (Customer).
          </p>
        )}

        {isCustomer && (
          <>
            {addressNotice && (
              <p role="status" className="rounded border border-green-200 bg-green-50 p-3 text-sm text-green-800">
                {addressNotice}
              </p>
            )}
            {(setDefaultMutation.isError || deleteAddressMutation.isError) && (
              <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                {userProfileError(setDefaultMutation.error ?? deleteAddressMutation.error)}
              </p>
            )}

            {showAddressForm && (
              <form
                aria-label={editingAddressId !== null ? 'Chỉnh sửa địa chỉ' : 'Thêm địa chỉ mới'}
                className="space-y-4 rounded-lg border border-blue-200 bg-blue-50/40 p-4"
                onSubmit={handleAddressSubmit}
                noValidate
              >
                <h3 className="m-0! text-base! font-semibold! text-gray-900!">
                  {editingAddressId !== null ? 'Chỉnh sửa địa chỉ giao hàng' : 'Thêm địa chỉ giao hàng mới'}
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="text-sm font-medium">Người nhận *</span>
                    <input
                      aria-label="Người nhận"
                      className={fieldClass}
                      maxLength={150}
                      required
                      value={addressForm.recipientName}
                      onChange={e => setAddressForm({ ...addressForm, recipientName: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-sm font-medium">Số điện thoại người nhận *</span>
                    <input
                      aria-label="Số điện thoại người nhận"
                      className={fieldClass}
                      maxLength={20}
                      placeholder="VD: 0901234567"
                      required
                      value={addressForm.recipientPhone}
                      onChange={e => setAddressForm({ ...addressForm, recipientPhone: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-sm font-medium">Tỉnh / Thành phố *</span>
                    <input
                      aria-label="Tỉnh / Thành phố"
                      className={fieldClass}
                      maxLength={100}
                      required
                      value={addressForm.province}
                      onChange={e => setAddressForm({ ...addressForm, province: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-sm font-medium">Quận / Huyện *</span>
                    <input
                      aria-label="Quận / Huyện"
                      className={fieldClass}
                      maxLength={100}
                      required
                      value={addressForm.district}
                      onChange={e => setAddressForm({ ...addressForm, district: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-sm font-medium">Phường / Xã *</span>
                    <input
                      aria-label="Phường / Xã"
                      className={fieldClass}
                      maxLength={100}
                      required
                      value={addressForm.ward}
                      onChange={e => setAddressForm({ ...addressForm, ward: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-sm font-medium">Địa chỉ cụ thể *</span>
                    <input
                      aria-label="Địa chỉ cụ thể"
                      className={fieldClass}
                      maxLength={255}
                      required
                      value={addressForm.streetAddress}
                      onChange={e => setAddressForm({ ...addressForm, streetAddress: e.target.value })}
                    />
                  </label>
                  <label className="flex items-center gap-2 sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={isFirstAddress ? true : addressForm.isDefault}
                      disabled={isOnlyDefault || isFirstAddress}
                      onChange={e => setAddressForm({ ...addressForm, isDefault: e.target.checked })}
                    />
                    <span className="text-sm">Đặt làm địa chỉ mặc định</span>
                  </label>
                  {isFirstAddress && (
                    <p className="text-xs text-gray-600 sm:col-span-2">
                      Địa chỉ đầu tiên sẽ tự động được đặt làm địa chỉ mặc định.
                    </p>
                  )}
                  {editingAddress?.isDefault && !isOnlyDefault && !addressForm.isDefault && (
                    <p className="text-xs text-amber-800 sm:col-span-2">
                      Bỏ chọn mặc định sẽ tự động chuyển mặc định sang địa chỉ gần nhất còn lại.
                    </p>
                  )}
                </div>

                {addressValidationError ? (
                  <p role="alert" className="text-sm text-red-700">{addressValidationError}</p>
                ) : saveAddressMutation.isError ? (
                  <p role="alert" className="text-sm text-red-700">{userProfileError(saveAddressMutation.error)}</p>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <button type="submit" className={primaryButtonClass} disabled={saveAddressMutation.isPending}>
                    {saveAddressMutation.isPending ? 'Đang lưu...' : 'Lưu địa chỉ'}
                  </button>
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={saveAddressMutation.isPending}
                    onClick={() => {
                      saveAddressMutation.reset();
                      setShowAddressForm(false);
                      setEditingAddressId(null);
                      setAddressValidationError(null);
                    }}
                  >
                    Hủy
                  </button>
                </div>
              </form>
            )}

            {addressesQuery.isPending && <p role="status">Đang tải sổ địa chỉ...</p>}
            {addressesQuery.isError && (
              <div role="alert" className="space-y-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                <p>{userProfileError(addressesQuery.error)}</p>
                <button type="button" className={buttonClass} onClick={() => { void addressesQuery.refetch(); }}>
                  Thử lại
                </button>
              </div>
            )}
            {addressesQuery.data && addressesQuery.data.length === 0 && !showAddressForm && (
              <p className="text-sm text-gray-600">
                Bạn chưa lưu địa chỉ giao hàng nào. Hãy thêm địa chỉ mặc định để thanh toán nhanh hơn.
              </p>
            )}
            {addressesQuery.data && addressesQuery.data.length > 0 && (
              <ul className="space-y-3">
                {addressesQuery.data.map(address => (
                  <li
                    key={address.id}
                    className={`rounded-lg border p-4 ${address.isDefault ? 'border-blue-400 bg-blue-50/30' : 'border-gray-200'}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="font-semibold">
                          {address.recipientName} · <span className="font-normal text-gray-700">{address.recipientPhone}</span>
                          {address.isDefault && (
                            <span className="ml-2 rounded bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">
                              Mặc định
                            </span>
                          )}
                        </p>
                        <p className="text-sm text-gray-700">
                          {address.streetAddress}, {address.ward}, {address.district}, {address.province}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {!address.isDefault && (
                          <button
                            type="button"
                            className={buttonClass}
                            disabled={addressActionPending}
                            onClick={() => {
                              deleteAddressMutation.reset();
                              setAddressNotice(null);
                              setDefaultMutation.mutate(address.id);
                            }}
                          >
                            Đặt mặc định
                          </button>
                        )}
                        <button
                          type="button"
                          className={buttonClass}
                          disabled={addressActionPending}
                          onClick={() => openEditAddress(address)}
                        >
                          Chỉnh sửa
                        </button>
                        {confirmDeleteId === address.id ? (
                          <>
                            <button
                              type="button"
                              className="rounded bg-red-600 px-3 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50"
                              disabled={addressActionPending}
                              onClick={() => {
                                setDefaultMutation.reset();
                                setAddressNotice(null);
                                deleteAddressMutation.mutate(address.id);
                              }}
                            >
                              Xác nhận xóa
                            </button>
                            <button
                              type="button"
                              className={buttonClass}
                              disabled={addressActionPending}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Hủy
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="rounded border border-red-300 bg-white px-3 py-2 text-sm text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={addressActionPending}
                            onClick={() => setConfirmDeleteId(address.id)}
                          >
                            Xóa
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
