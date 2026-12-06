import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useAuthContext } from '../hooks/useAuthContext';
import { applyVoucher, formatVnd, voucherError } from '../lib/vouchers';
import type { ApplyVoucherResponse } from '../lib/vouchers';

interface VoucherApplyBoxProps {
  subtotal: number;
  categoryIds?: number[];
  applied?: ApplyVoucherResponse | null;
  onApplied?: (result: ApplyVoucherResponse) => void;
  onCleared?: () => void;
}

export function VoucherApplyBox({
  subtotal,
  categoryIds = [],
  applied = null,
  onApplied,
  onCleared,
}: VoucherApplyBoxProps) {
  const { getToken } = useAuthContext();
  const [code, setCode] = useState(applied?.code ?? '');

  const mutation = useMutation({
    mutationFn: (normalizedCode: string) =>
      applyVoucher(getToken, { code: normalizedCode, subtotal, categoryIds }),
    onSuccess: result => {
      setCode(result.code);
      onApplied?.(result);
    },
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) return;
    mutation.mutate(trimmed);
  };

  const handleClear = () => {
    setCode('');
    mutation.reset();
    onCleared?.();
  };

  return (
    <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-4 text-gray-900">
      <form className="flex flex-wrap items-end gap-2" onSubmit={handleSubmit}>
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium">
          Mã giảm giá
          <input
            className="rounded border border-gray-300 bg-white px-3 py-2 uppercase text-gray-900"
            value={code}
            maxLength={50}
            placeholder="Nhập mã voucher (vd: SOOPI10)"
            onChange={event => setCode(event.target.value)}
          />
        </label>
        <button
          type="submit"
          disabled={mutation.isPending || !code.trim()}
          className="rounded border border-gray-300 bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {mutation.isPending ? 'Đang kiểm tra...' : 'Áp dụng'}
        </button>
        {applied && (
          <button
            type="button"
            onClick={handleClear}
            className="rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700"
          >
            Gỡ mã
          </button>
        )}
      </form>

      {mutation.isError && (
        <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">
          {voucherError(mutation.error)}
        </p>
      )}

      {applied && !mutation.isError && (
        <div role="status" className="rounded bg-green-50 p-3 text-sm text-green-800">
          <p className="font-medium">
            Đã áp dụng mã {applied.code} ({applied.name})
          </p>
          <p>
            Giảm: {formatVnd(applied.discountAmount)} · Tạm tính sau giảm: {formatVnd(applied.finalTotal)}
          </p>
        </div>
      )}
    </div>
  );
}
