export const ADMIN_REDIRECT_KEY = 'soopi_admin_redirected_user';
export const ADMIN_PENDING_LOGIN_KEY = 'soopi_admin_pending_login';

export function hasPendingAdminLogin(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(ADMIN_PENDING_LOGIN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markPendingAdminLogin(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(ADMIN_PENDING_LOGIN_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

export function consumePendingAdminLogin(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const pending = window.sessionStorage.getItem(ADMIN_PENDING_LOGIN_KEY) === '1';
    window.sessionStorage.removeItem(ADMIN_PENDING_LOGIN_KEY);
    return pending;
  } catch {
    return false;
  }
}

export function clearAdminRedirectFlag(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(ADMIN_REDIRECT_KEY);
    window.sessionStorage.removeItem(ADMIN_PENDING_LOGIN_KEY);
  } catch {
    // Ignore storage errors
  }
}
