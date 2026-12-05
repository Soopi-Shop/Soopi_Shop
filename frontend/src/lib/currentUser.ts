import api from './axios';

interface CurrentUser {
  id: number;
  clerkUserId: string;
  role: 'CUSTOMER' | 'STAFF' | 'ADMIN';
  status: 'ACTIVE' | 'LOCKED';
}

export const loadCurrentUser = async (
  getToken: () => Promise<string | null>,
  signal?: AbortSignal,
): Promise<CurrentUser> => {
  const token = await getToken();
  if (!token) throw new Error('Authentication required');

  const response = await api.get<{ success: boolean; data: CurrentUser }>('/users/me', {
    signal,
    notifyOnError: false,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.data.success || !response.data.data) {
    throw new Error('Unable to load current user');
  }
  return response.data.data;
};
