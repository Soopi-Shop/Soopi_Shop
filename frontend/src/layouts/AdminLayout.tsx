import { useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { AuthActions } from '../components/AuthActions';
import { useAuthContext } from '../hooks/useAuthContext';

const PAGE_TITLES: [string, string][] = [
  ['/admin/dashboard', 'Dashboard'],
  ['/admin/orders', 'Đơn hàng'],
  ['/admin/inventory', 'Kho hàng'],
  ['/admin/products/new', 'Thêm sản phẩm'],
  ['/admin/products', 'Sản phẩm'],
  ['/admin/categories', 'Danh mục & thông số'],
  ['/admin/brands', 'Thương hiệu'],
  ['/admin/vouchers', 'Voucher'],
  ['/admin/reviews', 'Đánh giá'],
  ['/admin/users', 'Tài khoản'],
];

function resolvePageTitle(pathname: string): string {
  const found = PAGE_TITLES.find(([prefix]) => pathname.startsWith(prefix));
  return found ? found[1] : 'Tổng quan';
}

function navItemClass(active: boolean) {
  return `flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] transition ${
    active
      ? 'bg-zinc-100 font-bold text-zinc-950'
      : 'font-medium text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950'
  }`;
}

export const AdminLayout = () => {
  const [isOpen, setIsOpen] = useState(false);
  const { pathname } = useLocation();
  const { isConfigured, isAdmin, isStaff } = useAuthContext();
  const pageTitle = resolvePageTitle(pathname);
  const closeMenu = () => setIsOpen(false);

  return (
    <div className="min-h-screen bg-[#fcfcfd] text-zinc-950 md:flex">
      {/* Mobile Header Bar */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-200 bg-white px-4 py-3 md:hidden">
        <Link to="/admin/dashboard" className="inline-flex items-center gap-2 text-zinc-950 no-underline">
          <img
            src="/images/soopi-logo-mark.png"
            alt=""
            className="h-8 w-8 shrink-0 object-contain"
          />
          <span className="text-base font-extrabold tracking-tight">SOOPI</span>
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold text-zinc-600">
            {isStaff ? 'STAFF' : 'ADMIN'}
          </span>
        </Link>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls="admin-sidebar"
          className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-semibold text-zinc-900"
          onClick={() => setIsOpen(!isOpen)}
          aria-label="Toggle navigation menu"
        >
          Menu
        </button>
      </div>

      {/* Sidebar */}
      <aside
        id="admin-sidebar"
        className={`w-full shrink-0 border-zinc-200/80 bg-white px-4 py-5 md:sticky md:top-0 md:flex md:h-screen md:w-64 md:flex-col md:border-b-0 md:border-r md:overflow-visible ${
          isOpen
            ? 'fixed inset-x-0 top-[57px] bottom-0 z-30 flex flex-col overflow-y-auto border-t'
            : 'hidden'
        } md:block`}
      >
        <div className="mb-6 hidden items-center gap-2.5 px-2 md:flex">
          <img
            src="/images/soopi-logo-mark.png"
            alt=""
            className="h-9 w-9 shrink-0 object-contain"
          />
          <span className="text-lg font-extrabold tracking-tight text-zinc-950">SOOPI</span>
          <span className="ml-auto rounded-full bg-zinc-100 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-zinc-600">
            {isStaff ? 'STAFF' : 'ADMIN'}
          </span>
        </div>

        <nav className="flex flex-1 flex-col gap-5 overflow-y-auto" aria-label="Admin navigation">
          {isStaff && (
            <p className="mx-2 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-800">
              Staff Panel · Vận hành (Kho &amp; Đơn)
            </p>
          )}

          <div>
            <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Tổng quan
            </p>
            <div className="space-y-0.5">
              <Link
                to="/admin/dashboard"
                onClick={closeMenu}
                className={navItemClass(pathname === '/admin' || pathname.startsWith('/admin/dashboard'))}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
                  <rect x="3" y="3" width="7" height="9" rx="1.5" />
                  <rect x="14" y="3" width="7" height="5" rx="1.5" />
                  <rect x="14" y="12" width="7" height="9" rx="1.5" />
                  <rect x="3" y="16" width="7" height="5" rx="1.5" />
                </svg>
                <span>Dashboard</span>
              </Link>

              <Link
                to="/admin/orders"
                onClick={closeMenu}
                className={navItemClass(pathname.startsWith('/admin/orders'))}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
                  <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                  <path d="M3 6h18M16 10a4 4 0 0 1-8 0" />
                </svg>
                <span>Đơn hàng</span>
              </Link>

              <Link
                to="/admin/inventory"
                onClick={closeMenu}
                className={navItemClass(pathname.startsWith('/admin/inventory'))}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
                  <path d="m7.5 4.27 9 5.15M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                  <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
                </svg>
                <span>Kho hàng</span>
              </Link>

              {isAdmin && (
                <>
                  <Link
                    to="/admin/products"
                    onClick={closeMenu}
                    className={navItemClass(pathname.startsWith('/admin/products'))}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
                      <rect x="4" y="4" width="16" height="16" rx="2" />
                      <rect x="9" y="9" width="6" height="6" />
                    </svg>
                    <span>Sản phẩm</span>
                  </Link>

                  <Link
                    to="/admin/vouchers"
                    onClick={closeMenu}
                    className={navItemClass(pathname.startsWith('/admin/vouchers'))}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
                      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
                      <path d="M13 5v2M13 17v2M13 11v2" />
                    </svg>
                    <span>Voucher</span>
                  </Link>

                  <Link
                    to="/admin/reviews"
                    onClick={closeMenu}
                    className={navItemClass(pathname.startsWith('/admin/reviews'))}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                    <span>Đánh giá</span>
                  </Link>
                </>
              )}
            </div>
          </div>

          <div>
            <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Quản lý
            </p>
            <div className="space-y-0.5">
              {isAdmin && (
                <>
                  <Link
                    to="/admin/categories"
                    onClick={closeMenu}
                    className={navItemClass(pathname.startsWith('/admin/categories'))}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
                      <path d="M4 6h16M4 12h16M4 18h10" />
                    </svg>
                    <span>Danh mục &amp; thông số</span>
                  </Link>

                  <Link
                    to="/admin/brands"
                    onClick={closeMenu}
                    className={navItemClass(pathname.startsWith('/admin/brands'))}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
                      <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82Z" />
                      <line x1="7" y1="7" x2="7.01" y2="7" />
                    </svg>
                    <span>Thương hiệu</span>
                  </Link>

                  <Link
                    to="/admin/users"
                    onClick={closeMenu}
                    className={navItemClass(pathname.startsWith('/admin/users'))}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                    <span>Tài khoản</span>
                  </Link>
                </>
              )}

              <Link
                to="/"
                onClick={closeMenu}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium text-zinc-600 transition hover:bg-zinc-50 hover:text-zinc-950"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 12H5m0 0 6-6m-6 6 6 6" />
                </svg>
                <span>Về cửa hàng</span>
              </Link>
            </div>
          </div>
        </nav>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-zinc-200/80 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-2 text-sm text-zinc-500">
            <span className="hidden sm:inline">Quản trị</span>
            <span className="hidden text-zinc-300 sm:inline">/</span>
            <span className="font-bold text-zinc-950">{pageTitle}</span>
          </div>

          <div className="flex items-center gap-3">
            {isConfigured && <AuthActions />}
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
