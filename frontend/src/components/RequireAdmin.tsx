import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';

export const RequireAdmin = ({ children }: { children: ReactNode }) => {
  const { isLoaded, isSignedIn, isAdmin } = useAuthContext();

  if (!isLoaded) {
    return <p role="status">Đang kiểm tra quyền truy cập...</p>;
  }

  if (!isSignedIn || !isAdmin) {
    return <Navigate to="/" replace />;
  }

  return children;
};
