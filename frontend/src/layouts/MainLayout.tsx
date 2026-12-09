import { Link, Outlet } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';
import { useCart } from '../lib/cartStore';
import { AuthActions } from '../components/AuthActions';
import { AuthStatus } from '../components/AuthStatus';
import { CompareBar } from '../components/CompareBar';

export const MainLayout = () => {
  const { isConfigured, isAdmin } = useAuthContext();
  const cartItems = useCart();
  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b p-4 flex flex-wrap justify-between items-center gap-3" aria-label="Main header">
        <Link to="/" className="font-bold text-xl">Soopi Shop</Link>
        <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-3">
          <Link to="/" className="rounded px-3 py-2">Trang chủ</Link>
          <Link to="/products" className="rounded px-3 py-2">Sản phẩm</Link>
          <Link to="/compare" className="rounded px-3 py-2">So sánh</Link>
          {cartCount > 0 && (
            <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700" aria-label={`Giỏ hàng có ${cartCount} sản phẩm`}>
              Giỏ hàng ({cartCount})
            </span>
          )}
          {isAdmin && <Link to="/admin" className="rounded px-3 py-2">Quản trị</Link>}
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
