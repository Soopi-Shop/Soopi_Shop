export const ADMIN_REDIRECT_KEY = 'soopi_admin_redirected_user';

export function hasRedirectedAdmin(userId: number): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.sessionStorage.getItem(ADMIN_REDIRECT_KEY) === String(userId);
  } catch {
    return true;
  }
}

export function markAdminRedirected(userId: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(ADMIN_REDIRECT_KEY, String(userId));
  } catch {
    // Ignore storage errors
  }
}

export function clearAdminRedirectFlag(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(ADMIN_REDIRECT_KEY);
  } catch {
    // Ignore storage errors
  }
}
