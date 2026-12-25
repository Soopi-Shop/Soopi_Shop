import { Suspense, lazy } from 'react';
import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Routes, Route, useLocation } from 'react-router-dom';
import { MainLayout } from './layouts/MainLayout';
import { Home } from './pages/Home';
import { Promotions } from './pages/Promotions';
import { ProductSearch } from './pages/ProductSearch';
import { Cart } from './pages/Cart';
import { RequireAdmin } from './components/RequireAdmin';
import { RequireStaffOrAdmin } from './components/RequireStaffOrAdmin';
import { ApiErrorNotice } from './components/ApiErrorNotice';
import { AdminLoginRedirect } from './components/AdminLoginRedirect';
import { RouteErrorBoundary } from './components/RouteErrorBoundary';

const ProductDetail = lazy(() => import('./pages/ProductDetail').then(m => ({ default: m.ProductDetail })));
const ProductCompare = lazy(() => import('./pages/ProductCompare').then(m => ({ default: m.ProductCompare })));
const Checkout = lazy(() => import('./pages/Checkout').then(m => ({ default: m.Checkout })));
const PaymentResult = lazy(() => import('./pages/PaymentResult').then(m => ({ default: m.PaymentResult })));
const AccountProfile = lazy(() => import('./pages/AccountProfile').then(m => ({ default: m.AccountProfile })));
const CustomerOrders = lazy(() => import('./pages/CustomerOrders').then(m => ({ default: m.CustomerOrders })));

const AdminLayout = lazy(() => import('./layouts/AdminLayout').then(m => ({ default: m.AdminLayout })));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const AdminProducts = lazy(() => import('./pages/AdminProducts').then(m => ({ default: m.AdminProducts })));
const AdminProductEditor = lazy(() => import('./pages/AdminProductEditor').then(m => ({ default: m.AdminProductEditor })));
const AdminCatalogReference = lazy(() => import('./pages/AdminCatalogReference').then(m => ({ default: m.AdminCatalogReference })));
const AdminUsers = lazy(() => import('./pages/AdminUsers').then(m => ({ default: m.AdminUsers })));
const AdminVouchers = lazy(() => import('./pages/AdminVouchers').then(m => ({ default: m.AdminVouchers })));
const AdminInventory = lazy(() => import('./pages/AdminInventory').then(m => ({ default: m.AdminInventory })));
const AdminReviews = lazy(() => import('./pages/AdminReviews').then(m => ({ default: m.AdminReviews })));
const AdminOrders = lazy(() => import('./pages/AdminOrders').then(m => ({ default: m.AdminOrders })));

function LazyRoute({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <RouteErrorBoundary resetKey={pathname}>
      <Suspense fallback={<div className="p-6 text-center text-gray-600">Đang tải...</div>}>
        {children}
      </Suspense>
    </RouteErrorBoundary>
  );
}

function App() {
  return (
    <BrowserRouter>
      <ApiErrorNotice />
      <AdminLoginRedirect />
      <Routes>
        <Route path="/" element={<MainLayout />}>
          <Route index element={<Home />} />
          <Route path="promotions" element={<Promotions />} />
          <Route path="products" element={<ProductSearch />} />
          <Route path="products/:idOrSlug" element={<LazyRoute><ProductDetail /></LazyRoute>} />
          <Route path="compare" element={<LazyRoute><ProductCompare /></LazyRoute>} />
          <Route path="cart" element={<Cart />} />
          <Route path="orders" element={<LazyRoute><CustomerOrders /></LazyRoute>} />
          <Route path="checkout" element={<LazyRoute><Checkout /></LazyRoute>} />
          <Route path="payment/result" element={<LazyRoute><PaymentResult /></LazyRoute>} />
          <Route path="profile" element={<LazyRoute><AccountProfile /></LazyRoute>} />
        </Route>
        <Route path="/admin" element={<RequireStaffOrAdmin><LazyRoute><AdminLayout /></LazyRoute></RequireStaffOrAdmin>}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<LazyRoute><AdminDashboard /></LazyRoute>} />
          <Route path="orders" element={<LazyRoute><AdminOrders /></LazyRoute>} />
          <Route path="inventory" element={<LazyRoute><AdminInventory /></LazyRoute>} />
          <Route path="products" element={<RequireAdmin><LazyRoute><AdminProducts /></LazyRoute></RequireAdmin>} />
          <Route path="products/new" element={<RequireAdmin><LazyRoute><AdminProductEditor /></LazyRoute></RequireAdmin>} />
          <Route path="products/:id" element={<RequireAdmin><LazyRoute><AdminProductEditor /></LazyRoute></RequireAdmin>} />
          <Route path="categories" element={<RequireAdmin><LazyRoute><AdminCatalogReference key="categories" kind="categories" /></LazyRoute></RequireAdmin>} />
          <Route path="brands" element={<RequireAdmin><LazyRoute><AdminCatalogReference key="brands" kind="brands" /></LazyRoute></RequireAdmin>} />
          <Route path="categories/:categoryId/attributes" element={<RequireAdmin><LazyRoute><AdminCatalogReference kind="attributes" /></LazyRoute></RequireAdmin>} />
          <Route path="vouchers" element={<RequireAdmin><LazyRoute><AdminVouchers /></LazyRoute></RequireAdmin>} />
          <Route path="reviews" element={<RequireAdmin><LazyRoute><AdminReviews /></LazyRoute></RequireAdmin>} />
          <Route path="users" element={<RequireAdmin><LazyRoute><AdminUsers /></LazyRoute></RequireAdmin>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
