import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { MainLayout } from './layouts/MainLayout';
import { AdminLayout } from './layouts/AdminLayout';
import { RequireAdmin } from './components/RequireAdmin';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<MainLayout />}>
          <Route index element={<div>Home</div>} />
        </Route>
        <Route path="/admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route path="products" element={<div>Admin Products</div>} />
          <Route path="orders" element={<div>Admin Orders</div>} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
