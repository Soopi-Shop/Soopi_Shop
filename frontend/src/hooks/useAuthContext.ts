import { createContext, useContext } from 'react';

interface AuthContextType {
  isConfigured: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  isAdmin: boolean;
  currentUserId?: number;
  profileError: string | null;
  retryProfile: () => void;
  isRetryingProfile: boolean;
  getToken: () => Promise<string | null>;
}

export const AuthContext = createContext<AuthContextType>({
  isConfigured: false,
  isLoaded: true,
  isSignedIn: false,
  isAdmin: false,
  profileError: null,
  retryProfile: () => {},
  isRetryingProfile: false,
  getToken: async () => null,
});

export const useAuthContext = () => useContext(AuthContext);
