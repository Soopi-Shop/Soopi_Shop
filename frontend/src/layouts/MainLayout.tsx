import { Link, Outlet } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';
import { AuthActions } from '../components/AuthActions';
import { AuthStatus } from '../components/AuthStatus';
import { CompareBar } from '../components/CompareBar';

export const MainLayout = () => {
  const { isConfigured, isAdmin, isStaffOrAdmin } = useAuthContext();
  const canAccessPanel = Boolean(isStaffOrAdmin || isAdmin);

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b p-4 flex flex-wrap justify-between items-center gap-3" aria-label="Main header">
        <Link to="/" className="font-bold text-xl">Soopi Shop</Link>
        <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-3">
          <Link to="/" className="rounded px-3 py-2">Trang chủ</Link>
          <Link to="/products" className="rounded px-3 py-2">Sản phẩm</Link>
          <Link to="/compare" className="rounded px-3 py-2">So sánh</Link>
          {canAccessPanel && <Link to="/admin" className="rounded px-3 py-2">Quản trị</Link>}
          {isConfigured && <AuthActions />}
        </nav>
      </header>
      <main className="min-w-0 flex-grow p-4">
        <AuthStatus />
        <Outlet />
      </main>
      <CompareBar />
      <footer className="border-t p-4 text-center" aria-label="Footer">
        &copy; 2026 Soopi Shop
      </footer>
    </div>
  );
};
