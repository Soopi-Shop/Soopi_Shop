import { useAuth } from '@clerk/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { useAuthContext } from './useAuthContext';
import { catalogRequest } from '../lib/catalog';

export function useCatalog<T>(path: string | null) {
  const { getToken, isAdmin } = useAuthContext();
  const { sessionId } = useAuth();
  return useQuery({ queryKey: ['admin-catalog', sessionId, path],
    queryFn: ({ signal }) => catalogRequest<T>(getToken, 'GET', path!, undefined, signal),
    enabled: Boolean(path) && isAdmin && Boolean(sessionId), retry: false });
}
export function useCatalogMutation() {
  const { getToken } = useAuthContext();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (value: { method: 'POST' | 'PUT' | 'DELETE'; path: string; data?: unknown }) =>
      catalogRequest<unknown>(getToken, value.method, value.path, value.data),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['admin-catalog'] }); },
    onError: error => {
      if (axios.isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)) {
        void client.invalidateQueries({ queryKey: ['current-user'] });
      }
    },
  });
}
