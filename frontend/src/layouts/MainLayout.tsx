import { Link, Outlet } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';
import { useCustomerCartCount, useGuestCartSync, useHasQueryClient } from '../hooks/useCart';
import { guestCartTotalItems, useGuestCartStore } from '../stores/guestCartStore';
import { AuthActions } from '../components/AuthActions';
import { AuthStatus } from '../components/AuthStatus';
import { CompareBar } from '../components/CompareBar';

function CartCountBadge() {
  const { isLoaded, isSignedIn, role } = useAuthContext();
  const hasQueryClient = useHasQueryClient();
  const guestCount = useGuestCartStore((s) => guestCartTotalItems(s.entries));

  if (isSignedIn && role !== 'CUSTOMER') return null;
  if (hasQueryClient && isLoaded && isSignedIn && role === 'CUSTOMER') {
    return <CustomerCartBadge />;
  }
  return guestCount > 0 ? <Badge count={guestCount} /> : null;
}

function CustomerCartBadge() {
  const count = useCustomerCartCount();
  return count > 0 ? <Badge count={count} /> : null;
}

function Badge({ count }: { count: number }) {
  return (
    <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white" aria-label={`${count} sản phẩm trong giỏ`}>
      {count}
    </span>
  );
}

export const MainLayout = () => {
  const { isConfigured, isAdmin, isStaffOrAdmin, isSignedIn, role } = useAuthContext();
  useGuestCartSync();
  const showCartLink = !isSignedIn || role === 'CUSTOMER';
  const canAccessPanel = Boolean(isStaffOrAdmin || isAdmin);

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b p-4 flex flex-wrap justify-between items-center gap-3" aria-label="Main header">
        <Link to="/" className="font-bold text-xl">Soopi Shop</Link>
        <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-3">
          <Link to="/" className="rounded px-3 py-2">Trang chủ</Link>
          <Link to="/products" className="rounded px-3 py-2">Sản phẩm</Link>
          <Link to="/compare" className="rounded px-3 py-2">So sánh</Link>
          {showCartLink && (
            <Link to="/cart" className="inline-flex items-center gap-1.5 rounded px-3 py-2">
              <span>Giỏ hàng</span>
              <CartCountBadge />
            </Link>
          )}
          {isSignedIn && role === 'CUSTOMER' && (
            <Link to="/orders" className="rounded px-3 py-2">Đơn hàng của tôi</Link>
          )}
          {isSignedIn && <Link to="/profile" className="rounded px-3 py-2">Tài khoản</Link>}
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
