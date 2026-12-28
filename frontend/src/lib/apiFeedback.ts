import axios from 'axios';
import { dismissToast, showToast } from './toast';

let message: string | null = null;
let activeToastId: number | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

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
  const prevId = activeToastId;
  const prevMessage = message;
  message = text;
  if (prevId !== null && prevMessage !== text) {
    activeToastId = null;
    dismissToast(prevId);
  }
  activeToastId = showToast({
    kind: 'error',
    text,
    onDismiss: (id) => {
      if (activeToastId === id) {
        activeToastId = null;
        message = null;
        notify();
      }
    },
  });
  notify();
};

export const clearApiError = () => {
  const toastId = activeToastId;
  activeToastId = null;
  message = null;
  if (toastId !== null) {
    dismissToast(toastId);
  }
  notify();
};

export const getApiError = () => message;
export const subscribeApiErrors = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
