import { Suspense, lazy } from 'react';
import { BrowserRouter, Link, Navigate, Routes, Route } from 'react-router-dom';
import { MainLayout } from './layouts/MainLayout';
import { ProductSearch } from './pages/ProductSearch';
import { Cart } from './pages/Cart';
import { AdminLayout } from './layouts/AdminLayout';
import { RequireAdmin } from './components/RequireAdmin';
import { RequireStaffOrAdmin } from './components/RequireStaffOrAdmin';
import { ApiErrorNotice } from './components/ApiErrorNotice';
import { AdminDashboard } from './pages/AdminDashboard';
import { AdminProducts } from './pages/AdminProducts';
import { AdminProductEditor } from './pages/AdminProductEditor';
import { AdminCatalogReference } from './pages/AdminCatalogReference';
import { AdminUsers } from './pages/AdminUsers';
import { AdminVouchers } from './pages/AdminVouchers';
import { AdminReviews } from './pages/AdminReviews';

const ProductDetail = lazy(() => import('./pages/ProductDetail').then(m => ({ default: m.ProductDetail })));
const ProductCompare = lazy(() => import('./pages/ProductCompare').then(m => ({ default: m.ProductCompare })));

function App() {
  return (
    <BrowserRouter>
      <ApiErrorNotice />
      <Routes>
        <Route path="/" element={<MainLayout />}>
          <Route index element={<div>Home</div>} />
          <Route path="products" element={<ProductSearch />} />
          <Route
            path="products/:idOrSlug"
            element={
              <Suspense fallback={<div className="p-6 text-center text-gray-600">Đang tải...</div>}>
                <ProductDetail />
              </Suspense>
            }
          />
          <Route
            path="compare"
            element={
              <Suspense fallback={<div className="p-6 text-center text-gray-600">Đang tải...</div>}>
                <ProductCompare />
              </Suspense>
            }
          />
          <Route path="cart" element={<Cart />} />
          <Route
            path="checkout"
            element={(
              <section className="mx-auto max-w-3xl space-y-3 rounded-lg bg-white p-6 text-left text-gray-900">
                <h1 className="m-0! text-2xl! font-bold! text-gray-900!">Thanh toán đơn hàng</h1>
                <p className="text-sm text-gray-600">Chức năng đặt hàng (Checkout) đang được hoàn thiện ở task N1-38.</p>
                <Link to="/cart" className="inline-block rounded border border-gray-300 px-3 py-2 text-sm">Quay lại giỏ hàng</Link>
              </section>
            )}
          />
        </Route>
        <Route path="/admin" element={<RequireStaffOrAdmin><AdminLayout /></RequireStaffOrAdmin>}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboard />} />
          <Route path="orders" element={<div>Admin Orders</div>} />
          <Route path="products" element={<RequireAdmin><AdminProducts /></RequireAdmin>} />
          <Route path="products/new" element={<RequireAdmin><AdminProductEditor /></RequireAdmin>} />
          <Route path="products/:id" element={<RequireAdmin><AdminProductEditor /></RequireAdmin>} />
          <Route path="categories" element={<RequireAdmin><AdminCatalogReference key="categories" kind="categories" /></RequireAdmin>} />
          <Route path="brands" element={<RequireAdmin><AdminCatalogReference key="brands" kind="brands" /></RequireAdmin>} />
          <Route path="categories/:categoryId/attributes" element={<RequireAdmin><AdminCatalogReference kind="attributes" /></RequireAdmin>} />
          <Route path="vouchers" element={<RequireAdmin><AdminVouchers /></RequireAdmin>} />
          <Route path="reviews" element={<RequireAdmin><AdminReviews /></RequireAdmin>} />
          <Route path="users" element={<RequireAdmin><AdminUsers /></RequireAdmin>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
