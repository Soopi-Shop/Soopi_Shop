import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';
import {
  consumePendingAdminLogin,
  markPendingAdminLogin,
} from '../lib/adminRedirect';

/**
 * Redirects ADMIN users straight to /admin/dashboard after signing in within
 * the current tab (surviving full-page reloads triggered by Clerk).
 * A brand-new tab opened while already authenticated has no sessionStorage
 * marker, so storefront links are never hijacked.
 */
export function AdminLoginRedirect() {
  const { isLoaded, isSignedIn, isAdmin } = useAuthContext();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isLoaded) return;

    if (!isSignedIn) {
      markPendingAdminLogin();
      return;
    }

    if (!consumePendingAdminLogin()) return;
    if (!isAdmin) return;

    if (!location.pathname.startsWith('/admin')) {
      navigate('/admin/dashboard', { replace: true });
    }
  }, [isLoaded, isSignedIn, isAdmin, location.pathname, navigate]);

  return null;
}
