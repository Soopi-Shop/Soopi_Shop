import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

// Hàm để set token từ bên ngoài (có thể gọi từ AuthContext/Component)
let authToken: string | null = null;
export const setAuthToken = (token: string | null) => {
  authToken = token;
};

// Request interceptor
api.interceptors.request.use(async (config) => {
  if (authToken) {
    config.headers.Authorization = `Bearer ${authToken}`;
  }
  return config;
});

// Response interceptor
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      console.error('Unauthorized — redirect to login');
    }
    return Promise.reject(error);
  }
);

export default api;
