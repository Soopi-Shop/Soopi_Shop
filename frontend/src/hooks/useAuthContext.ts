import { createContext, useContext } from 'react';

interface AuthContextType {
  isConfigured: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  isAdmin: boolean;
  getToken: () => Promise<string | null>;
}

export const AuthContext = createContext<AuthContextType>({
  isConfigured: false,
  isLoaded: true,
  isSignedIn: false,
  isAdmin: false,
  getToken: async () => null,
});

export const useAuthContext = () => useContext(AuthContext);
