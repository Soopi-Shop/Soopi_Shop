import { useAuth } from '@clerk/react';
import { useEffect, useState } from 'react';

export const useAuthToken = () => {
  const { getToken } = useAuth();
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    const fetchToken = async () => {
      try {
        const t = await getToken();
        setToken(t);
      } catch (e) {
        console.error('Error fetching token:', e);
      }
    };
    fetchToken();
  }, [getToken]);

  return token;
};
