import { createContext, useContext } from 'react';

interface AuthContextType {
  getToken: () => Promise<string | null>;
}

export const AuthContext = createContext<AuthContextType>({
  getToken: async () => null,
});

export const useAuthContext = () => useContext(AuthContext);
