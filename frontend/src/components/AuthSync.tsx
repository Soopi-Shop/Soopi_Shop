import { useAuth } from '@clerk/react';
import { useEffect } from 'react';
import { setAuthToken } from '../lib/axios';

export const AuthSync = () => {
  const { getToken, isSignedIn } = useAuth();

  useEffect(() => {
    const syncToken = async () => {
      if (isSignedIn) {
        const token = await getToken();
        setAuthToken(token);
      } else {
        setAuthToken(null);
      }
    };
    syncToken();
  }, [getToken, isSignedIn]);

  return null;
};
