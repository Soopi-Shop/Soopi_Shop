import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthContext } from '../hooks/useAuthContext';
import { accountError, changeAccount, listAccounts } from '../lib/adminUsers';
import type { AccountChange, AccountFilters, AccountStatus, Role } from '../lib/adminUsers';

const roles: Role[] = ['CUSTOMER', 'STAFF', 'ADMIN'];
const control = 'rounded border border-gray-300 bg-white px-3 py-2 text-gray-900 disabled:opacity-50';

export function AdminUsers() {
  const { getToken, currentUserId, isAdmin } = useAuthContext();
  const client = useQueryClient();
  const [filters, setFilters] = useState<AccountFilters>({ query: '', role: '', status: '', page: 0 });
  const [search, setSearch] = useState('');
  const [change, setChange] = useState<AccountChange | null>(null);
  const [success, setSuccess] = useState('');
  const [accessRevoked, setAccessRevoked] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const accounts = useQuery({
    queryKey: ['admin-users', currentUserId, filters],
    queryFn: ({ signal }) => listAccounts(getToken, filters, signal),
    enabled: isAdmin && !accessRevoked && currentUserId !== undefined,
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (value: AccountChange) => changeAccount(getToken, value),
    onSuccess: async (updated, submitted) => {
      setChange(null);
      setSuccess('Đã cập nhật tài khoản thành công.');
      if (submitted.user.id === currentUserId && updated.role !== 'ADMIN') {
        setAccessRevoked(true);
        await client.cancelQueries({ queryKey: ['admin-users'] });
        await client.invalidateQueries({ queryKey: ['admin-users'], refetchType: 'none' });
        await client.invalidateQueries({ queryKey: ['current-user'] });
        return;
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin-users'] }),
        client.invalidateQueries({ queryKey: ['current-user'] }),
      ]);
    },
    onError: () => {
      // Permissions can change while the current screen is open.
      void client.invalidateQueries({ queryKey: ['current-user'] });
    },
  });
  useEffect(() => {
    if (change && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [change]);
  const confirm = (value: AccountChange) => {
    mutation.reset();
    setSuccess('');
    setChange(value);
  };
  const data = accounts.data;
  const lastPage = Math.max(0, (data?.totalPages ?? 1) - 1);
  const needsPageCorrection = Boolean(data && filters.page > lastPage);
  // Adjust before commit so a shrinking result never renders an impossible page number.
  if (needsPageCorrection && !accounts.isError) {
    setFilters({ ...filters, page: lastPage });
  }

  if (accessRevoked) return <p role="status">Đã đổi vai trò. Đang cập nhật quyền truy cập của bạn...</p>;

  return (
    <section className="mx-auto max-w-6xl space-y-5 rounded-lg bg-white p-4 text-left text-gray-900">
      <div>
        <h1 className="text-2xl font-bold">Quản lý tài khoản</h1>
        <p className="mt-1 text-gray-600">Tra cứu người dùng, quản lý vai trò và trạng thái truy cập.</p>
      </div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
        event.preventDefault(); setFilters({ ...filters, query: search.trim(), page: 0 });
      }}>
        <label className="flex min-w-0 flex-1 flex-col gap-1">Tìm người dùng
          <input className={control} value={search} maxLength={150} placeholder="Tên, email hoặc số điện thoại"
            onChange={event => setSearch(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1">Vai trò
          <select className={control} value={filters.role} onChange={event => setFilters({ ...filters, role: event.target.value as Role | '', page: 0 })}>
            <option value="">Tất cả vai trò</option>
            {roles.map(role => <option key={role}>{role}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">Trạng thái
          <select className={control} value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value as AccountStatus | '', page: 0 })}>
            <option value="">Tất cả trạng thái</option>
            <option value="ACTIVE">Hoạt động</option><option value="LOCKED">Đã khóa</option>
          </select>
        </label>
        <button className={control} type="submit">Tìm kiếm</button>
        <button className={control} type="button" disabled={accounts.isFetching} onClick={() => { void accounts.refetch(); }}>Tải lại</button>
      </form>
      {success && <p role="status" className="rounded bg-green-50 p-3 text-green-800">{success}</p>}
      {(accounts.isPending || needsPageCorrection) && <p role="status">Đang tải danh sách tài khoản...</p>}
      {accounts.isError && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{accountError(accounts.error)}</p>}
      {data && !accounts.isError && !needsPageCorrection && <>
        <p role="status">{data.totalElements} tài khoản{accounts.isFetching ? ' · Đang cập nhật...' : ''}</p>
        {data.items.length === 0 ? <p>Không tìm thấy tài khoản phù hợp.</p> :
          <div className="overflow-x-auto rounded border border-gray-200">
            <table className="w-full text-sm">
              <caption className="sr-only">Danh sách tài khoản người dùng</caption>
              <thead className="bg-gray-50"><tr>
                {['Người dùng', 'Liên hệ', 'Vai trò', 'Trạng thái', 'Thao tác'].map(label => <th key={label} className="p-3 text-left">{label}</th>)}
              </tr></thead>
              <tbody>{data.items.map(user => <tr key={user.id} className="border-t border-gray-200">
                <td className="p-3 font-medium">{user.fullName}{user.id === currentUserId && <span className="block text-xs text-gray-500">Tài khoản của bạn</span>}</td>
                <td className="p-3"><span className="block break-all">{user.email}</span><span>{user.phone || 'Chưa có số điện thoại'}</span></td>
                <td className="p-3"><select className={control} aria-label={`Vai trò của ${user.email}`} value={user.role}
                  disabled={mutation.isPending || Boolean(user.clerkDeletedAt)} onChange={event => confirm({ user, role: event.target.value as Role })}>
                  {roles.map(role => <option key={role}>{role}</option>)}
                </select></td>
                <td className="whitespace-nowrap p-3">{user.clerkDeletedAt ? 'Đã xóa trên Clerk' : user.status === 'ACTIVE' ? 'Hoạt động' : 'Đã khóa'}</td>
                <td className="p-3"><button className={control} type="button"
                  disabled={mutation.isPending || user.id === currentUserId || Boolean(user.clerkDeletedAt)}
                  title={user.clerkDeletedAt ? 'Tài khoản đã bị xóa trên Clerk' : user.id === currentUserId ? 'Bạn không thể tự khóa tài khoản' : undefined}
                  onClick={() => confirm({ user, status: user.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE' })}>
                  {user.status === 'ACTIVE' ? 'Khóa' : 'Mở khóa'}
                </button></td>
              </tr>)}</tbody>
            </table>
          </div>}
        <nav className="flex flex-wrap items-center gap-3" aria-label="Phân trang tài khoản">
          <button className={control} disabled={filters.page === 0 || accounts.isFetching} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Trang trước</button>
          <span>Trang {data.page + 1} / {Math.max(1, data.totalPages)}</span>
          <button className={control} disabled={filters.page + 1 >= data.totalPages || accounts.isFetching} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Trang sau</button>
        </nav>
      </>}
      {change && <dialog ref={dialog} aria-labelledby="account-confirm-title"
        className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-lg border border-gray-200 bg-white p-6 text-gray-900 shadow-xl backdrop:bg-black/40"
        onCancel={event => { if (mutation.isPending) event.preventDefault(); else setChange(null); }}>
        <h2 id="account-confirm-title" className="text-xl font-bold">Xác nhận thay đổi tài khoản</h2>
        <p className="my-4 break-words">{change.user.email}: {change.role ? `đổi vai trò thành ${change.role}` : change.status === 'LOCKED' ? 'khóa quyền truy cập' : 'mở khóa quyền truy cập'}.</p>
        {change.user.id === currentUserId && change.role !== 'ADMIN' && <p className="mb-4">Bạn sẽ mất quyền truy cập khu vực Admin sau thao tác này.</p>}
        {mutation.isError && <p role="alert" className="mb-4 text-red-700">{accountError(mutation.error)}</p>}
        <div className="flex justify-end gap-3">
          <button className={control} disabled={mutation.isPending} onClick={() => setChange(null)}>Hủy</button>
          <button className={control} disabled={mutation.isPending} onClick={() => mutation.mutate(change)}>{mutation.isPending ? 'Đang lưu...' : 'Xác nhận'}</button>
        </div>
      </dialog>}
    </section>
  );
}
