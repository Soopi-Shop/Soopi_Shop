import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { MainLayout } from './layouts/MainLayout';
import { AdminLayout } from './layouts/AdminLayout';
import { AuthSync } from './components/AuthSync';

function App() {
  return (
    <BrowserRouter>
      <AuthSync />
      <Routes>
        <Route path="/" element={<MainLayout />}>
          <Route index element={<div>Home</div>} />
        </Route>
        <Route path="/admin" element={<AdminLayout />}>
          <Route path="products" element={<div>Admin Products</div>} />
          <Route path="orders" element={<div>Admin Orders</div>} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
