import { ClerkFailed, Show, SignInButton, SignUpButton, UserButton, useClerk } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { clearApiError, showApiError } from '../lib/apiFeedback';

const LogoutButton = () => {
  const { signOut } = useClerk();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);

  const logout = async () => {
    setPending(true);
    try {
      await signOut({ redirectUrl: '/' });
      queryClient.removeQueries({ queryKey: ['current-user'] });
      clearApiError();
    } catch {
      showApiError('Không thể đăng xuất. Vui lòng kiểm tra kết nối và thử lại.');
    } finally {
      setPending(false);
    }
  };

  return (
    <button type="button" onClick={logout} disabled={pending} className="rounded border px-3 py-2 disabled:opacity-50">
      {pending ? 'Đang đăng xuất…' : 'Đăng xuất'}
    </button>
  );
};

export const AuthActions = () => (
  <div className="flex flex-wrap items-center gap-2">
    <ClerkFailed>
      <p role="alert">Không thể tải dịch vụ đăng nhập. Vui lòng tải lại trang và thử lại.</p>
    </ClerkFailed>
    <Show when="signed-out">
      <SignInButton mode="modal">
        <button type="button" className="rounded border px-3 py-2">Đăng nhập</button>
      </SignInButton>
      <SignUpButton mode="modal">
        <button type="button" className="rounded border px-3 py-2">Đăng ký</button>
      </SignUpButton>
    </Show>
    <Show when="signed-in">
      <UserButton />
      <LogoutButton />
    </Show>
  </div>
);
