import { useState } from 'react';
import { Link, Outlet } from 'react-router-dom';

export const AdminLayout = () => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Mobile Toggle */}
      <button
        type="button"
        aria-expanded={isOpen}
        className="md:hidden p-4 bg-gray-100"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Toggle navigation menu"
      >
        Menu
      </button>

      {/* Sidebar */}
      <aside className={`w-64 border-r p-4 ${isOpen ? 'block' : 'hidden'} md:block`}>
        <nav className="space-y-2" aria-label="Admin navigation">
          <div className="font-bold mb-4">Admin Panel</div>
          <Link to="/admin/products" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Products</Link>
          <Link to="/admin/orders" onClick={() => setIsOpen(false)} className="block p-2 hover:bg-gray-100 rounded">Orders</Link>
        </nav>
      </aside>

      <main className="flex-grow p-4">
        <Outlet />
      </main>
    </div>
  );
};
