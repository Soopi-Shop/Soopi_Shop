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
  const isAdmin = enabled && profile.isSuccess &&
    profile.data?.role === 'ADMIN' && profile.data?.status === 'ACTIVE';
  const profileError = enabled && profile.isError ? getApiErrorMessage(profile.error) :
    enabled && profile.data?.status === 'LOCKED' ? 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ hỗ trợ.' : null;
  const { refetch } = profile;
  const retryProfile = useCallback(() => { void refetch(); }, [refetch]);
  const value = useMemo(() => ({
    isConfigured: true,
    isLoaded: authLoaded,
    isSignedIn: Boolean(isSignedIn),
    isAdmin,
    role: enabled && profile.isSuccess && profile.data?.status === 'ACTIVE' ? profile.data.role : undefined,
    currentUserId: enabled ? profile.data?.id : undefined,
    profileError,
    retryProfile,
    isRetryingProfile: enabled && profile.isFetching,
    getToken,
  }), [authLoaded, isSignedIn, isAdmin, getToken, profileError, retryProfile, enabled, profile.isFetching, profile.isSuccess, profile.data?.id, profile.data?.role, profile.data?.status]);

  return (
    <AuthContext.Provider value={value}>
      <AuthSync />
      {children}
    </AuthContext.Provider>
  );
};
