import { useAuthContext } from '../hooks/useAuthContext';

export const AuthStatus = () => {
  const { isConfigured, profileError, retryProfile, isRetryingProfile } = useAuthContext();
  if (!isConfigured) {
    return <p role="status" className="mb-4 rounded border p-3">Đăng nhập hiện chưa khả dụng. Bạn vẫn có thể xem trang chủ.</p>;
  }
  if (!profileError) return null;

  return (
    <div role="alert" className="mb-4 rounded border border-red-600 bg-red-50 p-3 text-left text-red-900">
      <p>{profileError}</p>
      <button type="button" onClick={retryProfile} disabled={isRetryingProfile} className="mt-3 rounded border px-3 py-2 disabled:opacity-50">
        {isRetryingProfile ? 'Đang thử lại…' : 'Thử lại'}
      </button>
    </div>
  );
};
