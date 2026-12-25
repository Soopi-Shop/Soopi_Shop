import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';
import {
  clearAdminRedirectFlag,
  hasRedirectedAdmin,
  markAdminRedirected,
} from '../lib/adminRedirect';

/**
 * Redirects ADMIN users straight to /admin/dashboard once per sign-in session,
 * while still allowing them to click "Về cửa hàng" to browse the storefront freely.
 */
export function AdminLoginRedirect() {
  const { isLoaded, isSignedIn, isAdmin, currentUserId } = useAuthContext();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isLoaded) return;

    if (!isSignedIn) {
      clearAdminRedirectFlag();
      return;
    }

    if (!isAdmin || !currentUserId) return;
    if (hasRedirectedAdmin(currentUserId)) return;

    markAdminRedirected(currentUserId);
    if (!location.pathname.startsWith('/admin')) {
      navigate('/admin/dashboard', { replace: true });
    }
  }, [isLoaded, isSignedIn, isAdmin, currentUserId, location.pathname, navigate]);

  return null;
}
