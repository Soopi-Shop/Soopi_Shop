import { useAuth } from '@clerk/react';
import { useLayoutEffect } from 'react';
import api from '../lib/axios';

export const AuthSync = () => {
  const { getToken } = useAuth();

  useLayoutEffect(() => {
    const interceptor = api.interceptors.request.use(async (config) => {
      const token = await getToken();
      if (token) {
        config.headers.set('Authorization', `Bearer ${token}`);
      } else {
        config.headers.delete('Authorization');
      }
      return config;
    });

    return () => api.interceptors.request.eject(interceptor);
  }, [getToken]);

  return null;
};
