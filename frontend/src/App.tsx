import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom';
import { MainLayout } from './layouts/MainLayout';
import { ProductSearch } from './pages/ProductSearch';
import { RequireAdmin } from './components/RequireAdmin';
import { ApiErrorNotice } from './components/ApiErrorNotice';

const ProductDetail = lazy(() => import('./pages/ProductDetail').then(m => ({ default: m.ProductDetail })));
const AdminLayout = lazy(() => import('./layouts/AdminLayout').then(m => ({ default: m.AdminLayout })));
const AdminProducts = lazy(() => import('./pages/AdminProducts').then(m => ({ default: m.AdminProducts })));
const AdminProductEditor = lazy(() => import('./pages/AdminProductEditor').then(m => ({ default: m.AdminProductEditor })));
const AdminCatalogReference = lazy(() => import('./pages/AdminCatalogReference').then(m => ({ default: m.AdminCatalogReference })));
const AdminUsers = lazy(() => import('./pages/AdminUsers').then(m => ({ default: m.AdminUsers })));

function App() {
  return (
    <BrowserRouter>
      <ApiErrorNotice />
      <Suspense fallback={<div className="p-6 text-center text-gray-600">Đang tải...</div>}>
        <Routes>
          <Route path="/" element={<MainLayout />}>
            <Route index element={<div>Home</div>} />
            <Route path="products" element={<ProductSearch />} />
            <Route path="products/:idOrSlug" element={<ProductDetail />} />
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
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
