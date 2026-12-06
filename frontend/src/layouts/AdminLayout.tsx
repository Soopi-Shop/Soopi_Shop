import { useState } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { AuthActions } from '../components/AuthActions';

export const AdminLayout = () => {
  const [isOpen, setIsOpen] = useState(false);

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
          <div className="font-bold mb-4">Admin Panel</div>
          <Link to="/" className="block rounded p-2">Về cửa hàng</Link>
          <Link to="/admin/products" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Products</Link>
          <Link to="/admin/categories" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Danh mục & thông số</Link>
          <Link to="/admin/brands" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Thương hiệu</Link>
          <Link to="/admin/orders" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Orders</Link>
          <Link to="/admin/vouchers" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Voucher</Link>
          <Link to="/admin/users" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Tài khoản</Link>
        </nav>
      </aside>

      <main className="min-w-0 flex-grow p-4">
        <div className="mb-4 flex flex-wrap justify-end"><AuthActions /></div>
        <Outlet />
      </main>
    </div>
  );
};
