import { Suspense, lazy } from 'react';
import { BrowserRouter, Link, Navigate, Routes, Route } from 'react-router-dom';
import { MainLayout } from './layouts/MainLayout';
import { ProductSearch } from './pages/ProductSearch';
import { Cart } from './pages/Cart';
import { AdminLayout } from './layouts/AdminLayout';
import { RequireAdmin } from './components/RequireAdmin';
import { ApiErrorNotice } from './components/ApiErrorNotice';
import { AdminProducts } from './pages/AdminProducts';
import { AdminProductEditor } from './pages/AdminProductEditor';
import { AdminCatalogReference } from './pages/AdminCatalogReference';
import { AdminUsers } from './pages/AdminUsers';

const ProductDetail = lazy(() => import('./pages/ProductDetail').then(m => ({ default: m.ProductDetail })));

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
        <Route path="/admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route index element={<Navigate to="products" replace />} />
          <Route path="products" element={<AdminProducts />} />
          <Route path="products/new" element={<AdminProductEditor />} />
          <Route path="products/:id" element={<AdminProductEditor />} />
          <Route path="categories" element={<AdminCatalogReference key="categories" kind="categories" />} />
          <Route path="brands" element={<AdminCatalogReference key="brands" kind="brands" />} />
          <Route path="categories/:categoryId/attributes" element={<AdminCatalogReference kind="attributes" />} />
          <Route path="orders" element={<div>Admin Orders</div>} />
          <Route path="users" element={<AdminUsers />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
