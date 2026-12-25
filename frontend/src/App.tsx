import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom';
import { MainLayout } from './layouts/MainLayout';
import { Home } from './pages/Home';
import { Promotions } from './pages/Promotions';
import { ProductSearch } from './pages/ProductSearch';
import { Cart } from './pages/Cart';
import { AdminLayout } from './layouts/AdminLayout';
import { RequireAdmin } from './components/RequireAdmin';
import { RequireStaffOrAdmin } from './components/RequireStaffOrAdmin';
import { ApiErrorNotice } from './components/ApiErrorNotice';
import { AdminLoginRedirect } from './components/AdminLoginRedirect';
import { AdminDashboard } from './pages/AdminDashboard';
import { AdminProducts } from './pages/AdminProducts';
import { AdminProductEditor } from './pages/AdminProductEditor';
import { AdminCatalogReference } from './pages/AdminCatalogReference';
import { AdminUsers } from './pages/AdminUsers';
import { AdminVouchers } from './pages/AdminVouchers';
import { Checkout } from './pages/Checkout';
import { PaymentResult } from './pages/PaymentResult';
import { AdminInventory } from './pages/AdminInventory';
import { AdminReviews } from './pages/AdminReviews';
import { AccountProfile } from './pages/AccountProfile';
import { AdminOrders } from './pages/AdminOrders';
import { CustomerOrders } from './pages/CustomerOrders';

const ProductDetail = lazy(() => import('./pages/ProductDetail').then(m => ({ default: m.ProductDetail })));
const ProductCompare = lazy(() => import('./pages/ProductCompare').then(m => ({ default: m.ProductCompare })));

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
          <Route path="orders" element={<CustomerOrders />} />
          <Route path="checkout" element={<Checkout />} />
          <Route path="payment/result" element={<PaymentResult />} />
          <Route path="profile" element={<AccountProfile />} />
        </Route>
        <Route path="/admin" element={<RequireStaffOrAdmin><AdminLayout /></RequireStaffOrAdmin>}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboard />} />
          <Route path="orders" element={<AdminOrders />} />
          <Route path="inventory" element={<AdminInventory />} />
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
