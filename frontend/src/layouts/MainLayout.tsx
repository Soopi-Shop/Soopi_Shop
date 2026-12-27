import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';
import { useCustomerCartCount, useGuestCartSync, useHasQueryClient } from '../hooks/useCart';
import { guestCartTotalItems, useGuestCartStore } from '../stores/guestCartStore';
import { useCompare } from '../lib/compareStore';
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
    <span
      className="rounded-full bg-red-600 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white tabular-nums"
      aria-label={`${count} sản phẩm trong giỏ`}
    >
      {count}
    </span>
  );
}

function navLinkClass(active: boolean) {
  return `rounded-lg px-3.5 py-2 transition ${
    active ? 'bg-zinc-100 font-bold text-zinc-950' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
  }`;
}

export const MainLayout = () => {
  const { isConfigured, isAdmin, isStaffOrAdmin, isSignedIn, role } = useAuthContext();
  useGuestCartSync();
  const { items: compareItems } = useCompare();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [searchText, setSearchText] = useState('');

  const showCartLink = !isSignedIn || role === 'CUSTOMER';
  const canAccessPanel = Boolean(isStaffOrAdmin || isAdmin);
  const isFullBleed = pathname === '/' || pathname === '/promotions';

  const handleHeaderSearch = (event: FormEvent) => {
    event.preventDefault();
    const q = searchText.trim();
    navigate(q ? `/products?keyword=${encodeURIComponent(q)}` : '/products');
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-zinc-950">
      <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white/95 backdrop-blur" aria-label="Main header">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 md:h-16">
          <Link to="/" className="inline-flex shrink-0 items-center gap-2 text-zinc-950 no-underline">
            <img
              src="/images/soopi-logo-mark.png"
              alt=""
              className="h-8 w-8 shrink-0 object-contain md:h-9 md:w-9"
            />
            <span className="text-lg font-extrabold tracking-tight text-zinc-950">SOOPI</span>
            <span className="sr-only">Soopi Shop</span>
          </Link>

          <form role="search" onSubmit={handleHeaderSearch} className="hidden max-w-xl flex-1 md:flex">
            <label htmlFor="header-product-search" className="sr-only">Tìm kiếm linh kiện</label>
            <div className="flex w-full items-center gap-2 rounded-full border border-zinc-200 bg-zinc-100 px-4 py-2 text-sm transition focus-within:border-zinc-900 focus-within:bg-white">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="h-4 w-4 shrink-0 text-zinc-400"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                id="header-product-search"
                type="search"
                maxLength={100}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Tìm kiếm CPU, RTX 4070, RAM DDR5, SSD NVMe..."
                className="w-full min-w-0 bg-transparent text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none"
              />
            </div>
          </form>

          <div className="flex items-center gap-2">
            <Link
              to="/compare"
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 transition hover:border-zinc-900"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                className="h-4 w-4 text-zinc-700"
                aria-hidden="true"
              >
                <path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
              </svg>
              <span className="hidden sm:inline">So sánh</span>
              {compareItems.length > 0 && (
                <span className="rounded-full bg-zinc-950 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white tabular-nums">
                  {compareItems.length}
                </span>
              )}
            </Link>

            {showCartLink && (
              <Link
                to="/cart"
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 transition hover:border-zinc-900"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  className="h-4 w-4 text-zinc-700"
                  aria-hidden="true"
                >
                  <circle cx="9" cy="20" r="1.5" />
                  <circle cx="18" cy="20" r="1.5" />
                  <path d="M2 3h3l2.5 12h11l2-8H6.5" />
                </svg>
                <span>Giỏ hàng</span>
                <CartCountBadge />
              </Link>
            )}

            {isConfigured && <AuthActions />}
          </div>
        </div>

        <form role="search" onSubmit={handleHeaderSearch} className="border-t border-zinc-100 px-4 py-1.5 md:hidden" aria-label="Tìm kiếm linh kiện trên di động">
          <label htmlFor="mobile-header-product-search" className="sr-only">Tìm kiếm linh kiện</label>
          <div className="flex w-full items-center gap-2 rounded-full border border-zinc-200 bg-zinc-100 px-3.5 py-1.5 text-sm transition focus-within:border-zinc-900 focus-within:bg-white">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="h-4 w-4 shrink-0 text-zinc-400"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              id="mobile-header-product-search"
              type="search"
              maxLength={100}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Tìm CPU, VGA, RAM, SSD..."
              className="w-full min-w-0 bg-transparent text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none"
            />
          </div>
        </form>
      </header>

      <div className="border-b border-zinc-100 bg-white">
          <div className="mx-auto flex min-h-[54px] max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
            <Link
              to="/products"
              className="inline-flex items-center gap-2 text-[15px] font-bold text-zinc-950 transition hover:text-blue-600"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 text-zinc-950" aria-hidden="true">
                <rect x="3" y="3" width="8" height="8" rx="1.5" />
                <rect x="13" y="3" width="8" height="8" rx="1.5" />
                <rect x="3" y="13" width="8" height="8" rx="1.5" />
                <rect x="13" y="13" width="8" height="8" rx="1.5" />
              </svg>
              <span>Danh mục linh kiện</span>
            </Link>

            <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-1.5 sm:gap-3 text-[15px] font-semibold">
              <Link to="/" className={navLinkClass(pathname === '/')}>Trang chủ</Link>
              <Link to="/products" className={navLinkClass(pathname.startsWith('/products'))}>Sản phẩm</Link>
              <Link
                to="/promotions"
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition ${
                  pathname.startsWith('/promotions')
                    ? 'bg-red-50 font-bold text-red-700'
                    : 'text-red-600 hover:bg-red-50'
                }`}
              >
                <span>Khuyến mãi</span>
                <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-white">
                  HOT
                </span>
              </Link>
              {isSignedIn && role === 'CUSTOMER' && (
                <Link to="/orders" className={navLinkClass(pathname.startsWith('/orders'))}>Đơn hàng của tôi</Link>
              )}
              {isSignedIn && (
                <Link to="/profile" className={navLinkClass(pathname.startsWith('/profile'))}>Tài khoản</Link>
              )}
              {canAccessPanel && (
                <Link to="/admin/dashboard" className={navLinkClass(pathname.startsWith('/admin'))}>Quản trị</Link>
              )}
            </nav>

            {canAccessPanel ? (
              <Link
                to="/admin/dashboard"
                className="hidden items-center gap-1.5 rounded-lg bg-zinc-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-zinc-800 sm:inline-flex"
              >
                <span>Bảng quản trị</span>
                <span aria-hidden="true">→</span>
              </Link>
            ) : (
              <div className="hidden w-40 sm:block" aria-hidden="true" />
            )}
          </div>
      </div>

      <main className={isFullBleed ? 'min-w-0 flex-1 pb-16' : 'min-w-0 flex-1 px-4 pt-6 pb-16 sm:px-6'}>
        <div className={isFullBleed ? 'mx-auto max-w-7xl px-4 sm:px-6' : ''}>
          <AuthStatus />
        </div>
        <Outlet />
      </main>

      <CompareBar />

      <footer className="border-t border-zinc-800 bg-zinc-950 text-zinc-400" aria-label="Footer">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-4 py-12 sm:grid-cols-3 sm:px-6">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2.5 text-white">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-xs font-extrabold text-zinc-950">
                S
              </span>
              <span className="text-base font-extrabold tracking-tight">SOOPI</span>
            </div>
            <p className="text-xs leading-relaxed text-zinc-400">
              Hệ thống linh kiện PC &amp; workstation chính hãng — minh bạch thông số SKU, tồn kho thực tế và đánh giá xác thực.
            </p>
          </div>

          <div className="space-y-2.5 text-xs">
            <p className="font-semibold uppercase tracking-wider text-zinc-200">Khám phá</p>
            <ul className="space-y-1.5">
              <li><Link to="/products" className="hover:text-white">Tất cả linh kiện</Link></li>
              <li><Link to="/compare" className="hover:text-white">So sánh cấu hình</Link></li>
              <li><Link to="/cart" className="hover:text-white">Giỏ hàng</Link></li>
            </ul>
          </div>

          <div className="space-y-2.5 text-xs">
            <p className="font-semibold uppercase tracking-wider text-zinc-200">Cam kết kỹ thuật</p>
            <ul className="space-y-1.5 text-zinc-400">
              <li>Bảo hành chính hãng theo serial</li>
              <li>Đồng bộ tồn kho theo thời gian thực</li>
              <li>Đánh giá 100% từ đơn hàng hoàn tất</li>
            </ul>
          </div>
        </div>

        <div className="border-t border-zinc-800/80 px-4 py-4 text-center text-xs text-zinc-500">
          &copy; 2026 Soopi Shop. All rights reserved.
        </div>
      </footer>
    </div>
  );
};
