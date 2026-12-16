import axios from 'axios';
import api from './axios';
import { getApiErrorMessage } from './apiFeedback';

export interface UserProfile {
  id: number;
  clerkUserId: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: 'CUSTOMER' | 'STAFF' | 'ADMIN';
  status: 'ACTIVE' | 'LOCKED';
}

export interface UpdateProfileInput {
  fullName: string;
  phone: string;
}

export interface UserAddress {
  id: number;
  recipientName: string;
  recipientPhone: string;
  province: string;
  district: string;
  ward: string;
  streetAddress: string;
  isDefault: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AddressInput {
  recipientName: string;
  recipientPhone: string;
  province: string;
  district: string;
  ward: string;
  streetAddress: string;
  isDefault: boolean;
}

export const MAX_ADDRESSES_PER_USER = 20;

const VN_PHONE_REGEX = /^(?:0|\+84)[35789]\d{8}$/;

export function normalizePhone(raw: string): string {
  return raw.trim().replace(/[\s.-]+/g, '');
}

export function isValidVietnamPhone(raw: string): boolean {
  const compact = normalizePhone(raw);
  return compact.length <= 20 && VN_PHONE_REGEX.test(compact);
}

export function validateProfileForm(input: UpdateProfileInput, currentPhone?: string | null): string | null {
  const fullName = input.fullName.trim();
  if (!fullName) return 'Họ và tên không được để trống.';
  if (fullName.length > 150) return 'Họ và tên tối đa 150 ký tự.';
  const trimmedPhone = input.phone.trim();
  const unchangedLegacyPhone = Boolean(trimmedPhone && currentPhone && trimmedPhone === currentPhone.trim());
  if (trimmedPhone && !unchangedLegacyPhone && !isValidVietnamPhone(trimmedPhone)) {
    return 'Số điện thoại không hợp lệ (ví dụ: 0901234567 hoặc +84901234567).';
  }
  return null;
}

export function validateAddressForm(input: AddressInput): string | null {
  if (!input.recipientName.trim()) return 'Tên người nhận không được để trống.';
  if (input.recipientName.trim().length > 150) return 'Tên người nhận tối đa 150 ký tự.';
  if (!input.recipientPhone.trim()) return 'Số điện thoại người nhận không được để trống.';
  if (!isValidVietnamPhone(input.recipientPhone)) {
    return 'Số điện thoại người nhận không hợp lệ (ví dụ: 0901234567 hoặc +84901234567).';
  }
  if (!input.province.trim()) return 'Tỉnh/Thành phố không được để trống.';
  if (input.province.trim().length > 100) return 'Tỉnh/Thành phố tối đa 100 ký tự.';
  if (!input.district.trim()) return 'Quận/Huyện không được để trống.';
  if (input.district.trim().length > 100) return 'Quận/Huyện tối đa 100 ký tự.';
  if (!input.ward.trim()) return 'Phường/Xã không được để trống.';
  if (input.ward.trim().length > 100) return 'Phường/Xã tối đa 100 ký tự.';
  if (!input.streetAddress.trim()) return 'Địa chỉ cụ thể không được để trống.';
  if (input.streetAddress.trim().length > 255) return 'Địa chỉ cụ thể tối đa 255 ký tự.';
  return null;
}

async function authorization(getToken: () => Promise<string | null>) {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập để tiếp tục.');
  return { Authorization: `Bearer ${token}` };
}

export async function fetchMyProfile(
  getToken: () => Promise<string | null>,
  signal?: AbortSignal,
): Promise<UserProfile> {
  const response = await api.get<{ data: UserProfile }>('/users/me', {
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

export async function updateMyProfile(
  getToken: () => Promise<string | null>,
  input: UpdateProfileInput,
  currentPhone?: string | null,
): Promise<UserProfile> {
  const trimmedPhone = input.phone.trim();
  const phone = !trimmedPhone
    ? null
    : currentPhone && trimmedPhone === currentPhone.trim()
      ? trimmedPhone
      : normalizePhone(trimmedPhone);
  const response = await api.patch<{ data: UserProfile }>(
    '/users/me',
    { fullName: input.fullName.trim(), phone },
    { headers: await authorization(getToken), notifyOnError: false },
  );
  return response.data.data;
}

export async function fetchMyAddresses(
  getToken: () => Promise<string | null>,
  signal?: AbortSignal,
): Promise<UserAddress[]> {
  const response = await api.get<{ data: UserAddress[] }>('/users/me/addresses', {
    headers: await authorization(getToken),
    signal,
    notifyOnError: false,
  });
  return response.data.data;
}

export async function createMyAddress(
  getToken: () => Promise<string | null>,
  input: AddressInput,
): Promise<UserAddress> {
  const response = await api.post<{ data: UserAddress }>(
    '/users/me/addresses',
    {
      recipientName: input.recipientName.trim(),
      recipientPhone: normalizePhone(input.recipientPhone),
      province: input.province.trim(),
      district: input.district.trim(),
      ward: input.ward.trim(),
      streetAddress: input.streetAddress.trim(),
      isDefault: input.isDefault,
    },
    { headers: await authorization(getToken), notifyOnError: false },
  );
  return response.data.data;
}

export async function updateMyAddress(
  getToken: () => Promise<string | null>,
  addressId: number,
  input: AddressInput,
): Promise<UserAddress> {
  const response = await api.put<{ data: UserAddress }>(
    `/users/me/addresses/${addressId}`,
    {
      recipientName: input.recipientName.trim(),
      recipientPhone: normalizePhone(input.recipientPhone),
      province: input.province.trim(),
      district: input.district.trim(),
      ward: input.ward.trim(),
      streetAddress: input.streetAddress.trim(),
      isDefault: input.isDefault,
    },
    { headers: await authorization(getToken), notifyOnError: false },
  );
  return response.data.data;
}

export async function setDefaultMyAddress(
  getToken: () => Promise<string | null>,
  addressId: number,
): Promise<UserAddress> {
  const response = await api.patch<{ data: UserAddress }>(
    `/users/me/addresses/${addressId}/default`,
    undefined,
    { headers: await authorization(getToken), notifyOnError: false },
  );
  return response.data.data;
}

export async function deleteMyAddress(
  getToken: () => Promise<string | null>,
  addressId: number,
): Promise<void> {
  await api.delete(`/users/me/addresses/${addressId}`, {
    headers: await authorization(getToken),
    notifyOnError: false,
  });
}

export function userProfileError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const details = error.response?.data?.error?.details;
    if (Array.isArray(details) && details.length > 0 && typeof details[0]?.message === 'string') {
      return details[0].message;
    }
    const message = error.response?.data?.error?.message;
    if (typeof message === 'string') return message;
  }
  return getApiErrorMessage(error);
}
