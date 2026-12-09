import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom';
import { MainLayout } from './layouts/MainLayout';
import { ProductSearch } from './pages/ProductSearch';
import { AdminLayout } from './layouts/AdminLayout';
import { RequireAdmin } from './components/RequireAdmin';
import { ApiErrorNotice } from './components/ApiErrorNotice';
import { AdminProducts } from './pages/AdminProducts';
import { AdminProductEditor } from './pages/AdminProductEditor';
import { AdminCatalogReference } from './pages/AdminCatalogReference';
import { AdminUsers } from './pages/AdminUsers';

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
