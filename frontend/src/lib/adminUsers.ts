import api from './axios';
import { getApiErrorMessage } from './apiFeedback';
import axios from 'axios';

export type Role = 'CUSTOMER' | 'STAFF' | 'ADMIN';
export type AccountStatus = 'ACTIVE' | 'LOCKED';
export interface Account {
  id: number;
  clerkUserId: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: Role;
  status: AccountStatus;
  createdAt: string;
  updatedAt: string;
  clerkDeletedAt: string | null;
}
export interface AccountPage {
  items: Account[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}
export interface AccountFilters {
  query: string;
  role: Role | '';
  status: AccountStatus | '';
  page: number;
}
export type AccountChange = { user: Account } & ({ role: Role; status?: never } | { status: AccountStatus; role?: never });

async function authorization(getToken: () => Promise<string | null>) {
  const token = await getToken();
  if (!token) throw new Error('Vui lòng đăng nhập lại.');
  return { Authorization: `Bearer ${token}` };
}

export async function listAccounts(getToken: () => Promise<string | null>, filters: AccountFilters, signal?: AbortSignal) {
  const response = await api.get<{ data: AccountPage }>('/admin/users', {
    headers: await authorization(getToken), signal, notifyOnError: false,
    params: { ...filters, role: filters.role || undefined, status: filters.status || undefined, size: 20 },
  });
  return response.data.data;
}

export async function changeAccount(getToken: () => Promise<string | null>, change: AccountChange) {
  const field = change.role ? 'role' : 'status';
  const response = await api.patch<{ data: Account }>(`/admin/users/${change.user.id}/${field}`,
    { [field]: change[field] }, { headers: await authorization(getToken), notifyOnError: false });
  return response.data.data;
}

const messages: Record<string, string> = {
  USER_NOT_FOUND: 'Tài khoản không còn tồn tại. Vui lòng tải lại danh sách.',
  USER_SELF_LOCK_NOT_ALLOWED: 'Bạn không thể tự khóa tài khoản đang sử dụng.',
  USER_LAST_ADMIN_REQUIRED: 'Hệ thống phải còn ít nhất một Admin hoạt động.',
  USER_DELETED_ON_CLERK: 'Tài khoản đã bị xóa trên Clerk, không thể thay đổi quyền hoặc mở khóa.',
  VALIDATION_ERROR: 'Thông tin không hợp lệ. Vui lòng kiểm tra lại.',
};
export function accountError(error: unknown) {
  if (axios.isAxiosError(error)) {
    const code = error.response?.data?.error?.code;
    if (typeof code === 'string' && messages[code]) return messages[code];
  }
  return getApiErrorMessage(error);
}
