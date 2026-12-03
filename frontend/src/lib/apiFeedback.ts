import axios from 'axios';

let message: string | null = null;
const listeners = new Set<() => void>();

export const getApiErrorMessage = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 401) return 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.';
    if (error.response?.status === 403) return 'Bạn không có quyền truy cập hoặc tài khoản đã bị khóa.';
    if (!error.response) return 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối và thử lại.';
    if (error.response.status >= 500) return 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.';
  }
  return 'Không thể hoàn tất yêu cầu. Vui lòng thử lại.';
};

export const showApiError = (text: string) => {
  message = text;
  listeners.forEach((listener) => listener());
};

export const clearApiError = () => {
  message = null;
  listeners.forEach((listener) => listener());
};

export const getApiError = () => message;
export const subscribeApiErrors = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
