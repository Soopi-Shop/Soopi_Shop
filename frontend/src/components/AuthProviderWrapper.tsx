import { useAuth } from '@clerk/react';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import { AuthContext } from '../hooks/useAuthContext';
import { AuthSync } from './AuthSync';
import { loadCurrentUser } from '../lib/currentUser';
import { getApiErrorMessage } from '../lib/apiFeedback';

export const AuthProviderWrapper = ({ children }: { children: ReactNode }) => {
  const { getToken, isLoaded, isSignedIn, sessionId } = useAuth();
  const enabled = isLoaded && isSignedIn === true && Boolean(sessionId);
  const profile = useQuery({
    queryKey: ['current-user', sessionId],
    queryFn: ({ signal }) => loadCurrentUser(getToken, signal),
    enabled,
    staleTime: 0,
    retry: false,
  });
  const authLoaded = isLoaded && (!enabled || !profile.isPending);
  const activeRole = enabled && profile.isSuccess && profile.data?.status === 'ACTIVE'
    ? profile.data.role
    : undefined;
  const isAdmin = activeRole === 'ADMIN';
  const isStaff = activeRole === 'STAFF';
  const isStaffOrAdmin = isAdmin || isStaff;
  const profileError = enabled && profile.isError ? getApiErrorMessage(profile.error) :
    enabled && profile.data?.status === 'LOCKED' ? 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ hỗ trợ.' : null;
  const { refetch } = profile;
  const retryProfile = useCallback(() => { void refetch(); }, [refetch]);
  const value = useMemo(() => ({
    isConfigured: true,
    isLoaded: authLoaded,
    isSignedIn: Boolean(isSignedIn),
    isAdmin,
    isStaff,
    isStaffOrAdmin,
    role: activeRole,
    currentUserId: enabled ? profile.data?.id : undefined,
    profileError,
    retryProfile,
    isRetryingProfile: enabled && profile.isFetching,
    getToken,
  }), [authLoaded, isSignedIn, isAdmin, isStaff, isStaffOrAdmin, activeRole, getToken, profileError, retryProfile, enabled, profile.isFetching, profile.data?.id]);

  return (
    <AuthContext.Provider value={value}>
      <AuthSync />
      {children}
    </AuthContext.Provider>
  );
};
