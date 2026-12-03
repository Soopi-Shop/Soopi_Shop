import { useAuth } from '@clerk/react';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { AuthContext } from '../hooks/useAuthContext';
import { AuthSync } from './AuthSync';
import { loadCurrentUser } from '../lib/currentUser';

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
  const value = useMemo(() => ({
    isConfigured: true,
    isLoaded: authLoaded,
    isSignedIn: Boolean(isSignedIn),
    isAdmin,
    getToken,
  }), [authLoaded, isSignedIn, isAdmin, getToken]);

  return (
    <AuthContext.Provider value={value}>
      <AuthSync />
      {children}
    </AuthContext.Provider>
  );
};
