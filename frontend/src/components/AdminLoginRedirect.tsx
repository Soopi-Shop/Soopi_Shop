import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuthContext } from '../hooks/useAuthContext';
import {
  clearAdminRedirectFlag,
  markAdminRedirected,
} from '../lib/adminRedirect';

/**
 * Redirects ADMIN users straight to /admin/dashboard only when transitioning
 * from signed-out to signed-in in the current tab, so opening storefront links
 * in a new tab while already authenticated is never hijacked.
 */
export function AdminLoginRedirect() {
  const { isLoaded, isSignedIn, isAdmin, currentUserId } = useAuthContext();
  const location = useLocation();
  const navigate = useNavigate();
  const sawSignedOutRef = useRef(false);

  useEffect(() => {
    if (!isLoaded) return;

    if (!isSignedIn) {
      sawSignedOutRef.current = true;
      clearAdminRedirectFlag();
      return;
    }

    if (!sawSignedOutRef.current) return;
    if (!isAdmin || !currentUserId) return;

    sawSignedOutRef.current = false;
    markAdminRedirected(currentUserId);
    if (!location.pathname.startsWith('/admin')) {
      navigate('/admin/dashboard', { replace: true });
    }
  }, [isLoaded, isSignedIn, isAdmin, currentUserId, location.pathname, navigate]);

  return null;
}
