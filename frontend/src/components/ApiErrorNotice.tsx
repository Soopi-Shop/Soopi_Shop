import { useSyncExternalStore } from 'react';
import { clearApiError, getApiError, subscribeApiErrors } from '../lib/apiFeedback';

export const ApiErrorNotice = () => {
  const message = useSyncExternalStore(subscribeApiErrors, getApiError, () => null);
  if (!message) return null;

  return (
    <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-3 rounded border border-red-600 bg-red-50 p-3 text-left text-red-900">
      <p className="min-w-0 flex-1 break-words">{message}</p>
      <button type="button" onClick={clearApiError} className="rounded border px-3 py-2">Đóng</button>
    </div>
  );
};
