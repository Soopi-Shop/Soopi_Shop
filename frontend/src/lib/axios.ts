import axios from 'axios';
import { getApiErrorMessage, showApiError } from './apiFeedback';

declare module 'axios' {
  interface AxiosRequestConfig {
    notifyOnError?: boolean;
  }
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1',
  headers: {
    'Content-Type': 'application/json',
  },
});

// Response interceptor
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (!axios.isCancel(error) && error.config?.notifyOnError !== false) {
      showApiError(getApiErrorMessage(error));
    }
    return Promise.reject(error);
  }
);

export default api;
