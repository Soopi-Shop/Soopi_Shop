import { useState } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { AuthActions } from '../components/AuthActions';
import { useAuthContext } from '../hooks/useAuthContext';

export const AdminLayout = () => {
  const [isOpen, setIsOpen] = useState(false);
  const { isConfigured, isAdmin, isStaff } = useAuthContext();

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Mobile Toggle */}
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls="admin-sidebar"
        className="md:hidden p-4 bg-gray-100"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Toggle navigation menu"
      >
        Menu
      </button>

      {/* Sidebar */}
      <aside id="admin-sidebar" className={`w-full md:w-64 md:shrink-0 border-r p-4 ${isOpen ? 'block' : 'hidden'} md:block`}>
        <nav className="space-y-2" aria-label="Admin navigation">
          <div className="mb-4">
            <div className="font-bold">{isStaff ? 'Staff Panel' : 'Admin Panel'}</div>
            {isStaff && (
              <p className="mt-1 inline-block rounded bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800">
                Vận hành (Kho &amp; Đơn)
              </p>
            )}
          </div>
          <Link to="/" className="block rounded p-2">Về cửa hàng</Link>
          <Link to="/admin/dashboard" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Dashboard</Link>
          <Link to="/admin/orders" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Orders</Link>
          <Link to="/admin/inventory" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Kho hàng</Link>
          {isAdmin && (
            <>
              <Link to="/admin/products" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Products</Link>
              <Link to="/admin/categories" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Danh mục &amp; thông số</Link>
              <Link to="/admin/brands" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Thương hiệu</Link>
              <Link to="/admin/vouchers" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Voucher</Link>
              <Link to="/admin/reviews" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Đánh giá</Link>
              <Link to="/admin/users" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Tài khoản</Link>
            </>
          )}
        </nav>
      </aside>

      <main className="min-w-0 flex-grow p-4">
        {isConfigured && <div className="mb-4 flex flex-wrap justify-end"><AuthActions /></div>}
        <Outlet />
      </main>
    </div>
  );
};
