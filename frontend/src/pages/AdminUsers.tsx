import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Combobox } from '../components/Combobox';
import type { ComboboxOption } from '../components/Combobox';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAuthContext } from '../hooks/useAuthContext';
import { accountError, changeAccount, listAccounts } from '../lib/adminUsers';
import type { Account, AccountChange, AccountFilters, AccountStatus, Role } from '../lib/adminUsers';
import { showToast } from '../lib/toast';

const roles: Role[] = ['CUSTOMER', 'STAFF', 'ADMIN'];

const ROLE_LABELS: Record<Role, string> = {
  CUSTOMER: 'Khách hàng',
  STAFF: 'Nhân viên',
  ADMIN: 'Quản trị viên',
};

const ROLE_OPTIONS: ComboboxOption[] = roles.map(role => ({
  value: role,
  label: ROLE_LABELS[role],
}));

const ROLE_FILTER_OPTIONS: ComboboxOption[] = [
  { value: '', label: 'Tất cả vai trò' },
  ...ROLE_OPTIONS,
];

const STATUS_FILTER_OPTIONS: ComboboxOption[] = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'ACTIVE', label: 'Hoạt động' },
  { value: 'LOCKED', label: 'Đã khóa' },
];

const whiteBtn = 'inline-flex h-[34px] items-center justify-center whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
const inputClass = 'h-[34px] w-full min-w-0 rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-normal leading-5 text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-900 disabled:cursor-not-allowed disabled:opacity-50';
const filterLabel = 'flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-zinc-600';
const lockActionBtn = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 transition hover:border-red-500 hover:bg-red-50 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:text-zinc-400 disabled:hover:border-zinc-200 disabled:hover:bg-white';
const unlockActionBtn = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';

function getAccountStatusMeta(user: Account): { label: string; badgeClass: string } {
  if (user.clerkDeletedAt) {
    return { label: 'Đã xóa', badgeClass: 'bg-zinc-100 text-zinc-700' };
  }
  if (user.status === 'ACTIVE') {
    return { label: 'Hoạt động', badgeClass: 'bg-green-100 text-green-900' };
  }
  return { label: 'Đã khóa', badgeClass: 'bg-red-100 text-red-900' };
}

function buildConfirmDialog(
  change: AccountChange,
  currentUserId: number | undefined,
): { title: string; message: string; confirmLabel: string; tone: 'danger' | 'default' } {
  const { user } = change;
  if (change.role) {
    const baseMessage = `${user.fullName} (${user.email}) sẽ chuyển từ ${ROLE_LABELS[user.role]} sang ${ROLE_LABELS[change.role]}.`;
    const isSelfDemotion = user.id === currentUserId && change.role !== 'ADMIN';
    if (isSelfDemotion) {
      return {
        title: 'Đổi vai trò?',
        message: `${baseMessage} Bạn sẽ mất quyền truy cập khu vực quản trị ngay sau đó.`,
        confirmLabel: 'Đổi vai trò',
        tone: 'danger',
      };
    }
    const isPromoteOtherToAdmin = user.id !== currentUserId && change.role === 'ADMIN';
    return {
      title: 'Đổi vai trò?',
      message: isPromoteOtherToAdmin
        ? `${baseMessage} Người này sẽ có toàn quyền quản trị cửa hàng.`
        : baseMessage,
      confirmLabel: 'Đổi vai trò',
      tone: 'default',
    };
  }
  if (change.status === 'LOCKED') {
    return {
      title: 'Khóa tài khoản?',
      message: `${user.fullName} (${user.email}) sẽ không mua hàng, đánh giá hay quản trị được cho tới khi được mở khóa.`,
      confirmLabel: 'Khóa tài khoản',
      tone: 'danger',
    };
  }
  return {
    title: 'Mở khóa tài khoản?',
    message: `${user.fullName} (${user.email}) sẽ dùng lại được tài khoản.`,
    confirmLabel: 'Mở khóa',
    tone: 'default',
  };
}

export function AdminUsers() {
  const { getToken, currentUserId, isAdmin } = useAuthContext();
  const client = useQueryClient();
  const [filters, setFilters] = useState<AccountFilters>({ query: '', role: '', status: '', page: 0 });
  const [search, setSearch] = useState('');
  const [change, setChange] = useState<AccountChange | null>(null);
  const [accessRevoked, setAccessRevoked] = useState(false);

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
      const successText = submitted.role
        ? `Đã đổi vai trò của ${submitted.user.fullName} thành ${ROLE_LABELS[updated.role]}.`
        : submitted.status === 'LOCKED'
          ? `Đã khóa tài khoản ${submitted.user.fullName}.`
          : `Đã mở khóa tài khoản ${submitted.user.fullName}.`;
      showToast({ kind: 'success', text: successText });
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

  const confirm = (value: AccountChange) => {
    mutation.reset();
    setChange(value);
  };

  const data = accounts.data;
  const lastPage = Math.max(0, (data?.totalPages ?? 1) - 1);
  const needsPageCorrection = Boolean(data && filters.page > lastPage);
  // Adjust before commit so a shrinking result never renders an impossible page number.
  if (needsPageCorrection && !accounts.isError) {
    setFilters({ ...filters, page: lastPage });
  }

  if (accessRevoked) {
    return (
      <p role="status" className="mx-auto w-full min-w-0 max-w-7xl text-left text-sm text-zinc-600">
        Đã đổi vai trò. Đang cập nhật quyền truy cập của bạn...
      </p>
    );
  }

  const confirmConfig = change ? buildConfirmDialog(change, currentUserId) : null;

  return (
    <section className="mx-auto w-full min-w-0 max-w-7xl space-y-5 text-left text-zinc-950">
      <header className="flex min-w-0 flex-wrap items-center gap-2">
        <h1 className="m-0! text-2xl! font-extrabold! tracking-tight! text-zinc-950!">
          Quản lý tài khoản
        </h1>
      </header>

      <form
        className="rounded-2xl border border-zinc-200/80 bg-white p-3.5"
        onSubmit={event => {
          event.preventDefault();
          setFilters({ ...filters, query: search.trim(), page: 0 });
        }}
      >
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <label className={`${filterLabel} sm:col-span-2 lg:col-span-1`}>
            Tìm người dùng
            <input
              className={inputClass}
              value={search}
              maxLength={150}
              placeholder="Tên, email hoặc số điện thoại"
              onChange={event => setSearch(event.target.value)}
            />
          </label>

          <Combobox
            label="Vai trò"
            labelClassName="text-xs font-semibold text-zinc-600"
            value={filters.role}
            onChange={nextValue =>
              setFilters({ ...filters, role: nextValue as Role | '', page: 0 })
            }
            options={ROLE_FILTER_OPTIONS}
          />

          <Combobox
            label="Trạng thái"
            labelClassName="text-xs font-semibold text-zinc-600"
            value={filters.status}
            onChange={nextValue =>
              setFilters({ ...filters, status: nextValue as AccountStatus | '', page: 0 })
            }
            options={STATUS_FILTER_OPTIONS}
          />

          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-1">
            <button className={whiteBtn} type="submit">
              Tìm kiếm
            </button>
            <button
              className={whiteBtn}
              type="button"
              disabled={accounts.isFetching}
              onClick={() => {
                void accounts.refetch();
              }}
            >
              Tải lại
            </button>
          </div>
        </div>
      </form>

      {(accounts.isPending || (needsPageCorrection && !accounts.isError)) && (
        <p role="status" className="text-sm text-zinc-600">
          Đang tải danh sách tài khoản...
        </p>
      )}

      {accounts.isError && (
        <div
          role="alert"
          className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <p className="mt-0! mx-0! mb-3!">{accountError(accounts.error)}</p>
          <button
            type="button"
            className={whiteBtn}
            onClick={() => {
              void accounts.refetch();
            }}
          >
            Thử lại
          </button>
        </div>
      )}

      {data && !accounts.isError && !needsPageCorrection && (
        <div className="min-w-0 space-y-4">
          <div className="min-w-0">
            <p role="status" className="mt-0! mx-0! mb-3! text-xs font-medium tabular-nums text-zinc-500">
              {data.totalElements} tài khoản{accounts.isFetching ? ' · Đang cập nhật...' : ''}
            </p>

            {data.items.length === 0 ? (
              <p className="m-0! rounded-2xl border border-zinc-200/80 bg-white p-6 text-center text-sm text-zinc-500">
                Không tìm thấy tài khoản phù hợp.
              </p>
            ) : (
              <div className="min-w-0 overflow-x-auto rounded-2xl border border-zinc-200/80 bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <caption className="sr-only">Danh sách tài khoản người dùng</caption>
                  <thead className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold text-zinc-600">
                    <tr>
                      <th scope="col" className="whitespace-nowrap py-3 pl-4 pr-3 text-xs">Người dùng</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-xs">Liên hệ</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-xs">Vai trò</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-xs">Trạng thái</th>
                      <th scope="col" className="whitespace-nowrap py-3 pl-3 pr-4 text-right text-xs">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.items.map(user => {
                      const status = getAccountStatusMeta(user);
                      return (
                        <tr key={user.id} className="hover:bg-zinc-50/60">
                          <td className="min-w-[10rem] py-3 pl-4 pr-3 align-middle">
                            <div className="break-words text-sm font-medium text-zinc-900">
                              {user.fullName}
                            </div>
                            {user.id === currentUserId && (
                              <div className="mt-0.5 text-xs text-zinc-500">Tài khoản của bạn</div>
                            )}
                          </td>

                          <td className="min-w-[13rem] px-3 py-3 align-middle">
                            <div className="break-words [overflow-wrap:anywhere] text-sm text-zinc-900">
                              {user.email}
                            </div>
                            {user.phone ? (
                              <div className="mt-0.5 text-xs tabular-nums text-zinc-500">
                                {user.phone}
                              </div>
                            ) : (
                              <div className="mt-0.5 text-xs text-zinc-400">
                                Chưa có số điện thoại
                              </div>
                            )}
                          </td>

                          <td className="whitespace-nowrap px-3 py-3 align-middle">
                            <Combobox
                              size="sm"
                              className="w-[8.75rem]"
                              ariaLabel={`Vai trò của ${user.email}`}
                              value={user.role}
                              disabled={mutation.isPending || Boolean(user.clerkDeletedAt)}
                              options={ROLE_OPTIONS}
                              onChange={nextRole => {
                                if (nextRole !== user.role) {
                                  confirm({ user, role: nextRole as Role });
                                }
                              }}
                            />
                          </td>

                          <td className="whitespace-nowrap px-3 py-3 align-middle">
                            <span
                              className={`inline-flex shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${status.badgeClass}`}
                            >
                              {status.label}
                            </span>
                          </td>

                          <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right align-middle">
                            <button
                              className={user.status === 'ACTIVE' ? lockActionBtn : unlockActionBtn}
                              type="button"
                              disabled={
                                mutation.isPending
                                || user.id === currentUserId
                                || Boolean(user.clerkDeletedAt)
                              }
                              title={
                                user.clerkDeletedAt
                                  ? 'Tài khoản đã bị xóa'
                                  : user.id === currentUserId
                                    ? 'Bạn không thể tự khóa tài khoản'
                                    : undefined
                              }
                              onClick={() =>
                                confirm({ user, status: user.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE' })
                              }
                            >
                              {user.status === 'ACTIVE' ? 'Khóa' : 'Mở khóa'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <nav
            className="flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-600"
            aria-label="Phân trang tài khoản"
          >
            <button
              type="button"
              className={whiteBtn}
              disabled={filters.page === 0 || accounts.isFetching}
              onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
            >
              Trang trước
            </button>
            <span className="tabular-nums">
              Trang {data.page + 1} / {Math.max(1, data.totalPages)}
            </span>
            <button
              type="button"
              className={whiteBtn}
              disabled={filters.page + 1 >= data.totalPages || accounts.isFetching}
              onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
            >
              Trang sau
            </button>
          </nav>
        </div>
      )}

      {change && confirmConfig && (
        <ConfirmDialog
          title={confirmConfig.title}
          message={confirmConfig.message}
          confirmLabel={confirmConfig.confirmLabel}
          tone={confirmConfig.tone}
          pending={mutation.isPending}
          error={mutation.isError ? accountError(mutation.error) : undefined}
          onConfirm={() => mutation.mutate(change)}
          onCancel={() => setChange(null)}
        />
      )}
    </section>
  );
}
