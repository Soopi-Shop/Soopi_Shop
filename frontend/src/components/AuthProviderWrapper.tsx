import { useAuth, useUser } from '@clerk/react';
import type { ReactNode } from 'react';
import { AuthContext } from '../hooks/useAuthContext';
import { AuthSync } from './AuthSync';

export const AuthProviderWrapper = ({ children }: { children: ReactNode }) => {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const { user, isLoaded: isUserLoaded } = useUser();

  return (
    <AuthContext.Provider value={{
      isConfigured: true,
      isLoaded: isLoaded && isUserLoaded,
      isSignedIn: Boolean(isSignedIn),
      isAdmin: isSignedIn === true && user?.publicMetadata.role === 'ADMIN',
      getToken,
    }}>
      <AuthSync />
      {children}
    </AuthContext.Provider>
  );
};
