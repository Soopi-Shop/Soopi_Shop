import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';
import { AuthStatus } from './AuthStatus';
import { AuthActions } from './AuthActions';

/** Allows ACTIVE ADMIN and STAFF users into shared operational screens (e.g. Dashboard Read-only, Orders). */
export const RequireStaffOrAdmin = ({ children }: { children: ReactNode }) => {
  const { isLoaded, isSignedIn, isAdmin, isStaffOrAdmin, isConfigured, profileError } = useAuthContext();
  const allowed = Boolean(isStaffOrAdmin || isAdmin);

  if (!isLoaded) {
    return <p role="status">Đang kiểm tra quyền truy cập...</p>;
  }

  if (!isSignedIn || !allowed) {
    return (
      <section className="min-w-0 p-4 text-left">
        <h1 className="text-2xl">Truy cập khu vực vận hành</h1>
        <AuthStatus />
        {!profileError && isConfigured && (
          <p role="alert" className="mb-4">
            {isSignedIn
              ? 'Bạn không có quyền truy cập khu vực quản trị hoặc vận hành.'
              : 'Vui lòng đăng nhập bằng tài khoản nhân viên hoặc quản trị để tiếp tục.'}
          </p>
        )}
        {isConfigured && <AuthActions />}
        <Link to="/" className="mt-4 inline-block rounded border px-3 py-2">Về trang chủ</Link>
      </section>
    );
  }

  return children;
};
