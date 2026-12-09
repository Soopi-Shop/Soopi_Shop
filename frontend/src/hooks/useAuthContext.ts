import { createContext, useContext } from 'react';

export type UserRole = 'CUSTOMER' | 'STAFF' | 'ADMIN';

interface AuthContextType {
  isConfigured: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  isAdmin: boolean;
  isStaff?: boolean;
  isStaffOrAdmin?: boolean;
  role?: UserRole;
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
  isStaff: false,
  isStaffOrAdmin: false,
  profileError: null,
  retryProfile: () => {},
  isRetryingProfile: false,
  getToken: async () => null,
});

export const useAuthContext = () => useContext(AuthContext);
