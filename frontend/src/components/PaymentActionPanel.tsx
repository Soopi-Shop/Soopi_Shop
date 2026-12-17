import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useAuthContext } from '../hooks/useAuthContext';
import {
  checkoutError, completeMockPayment, createCodPaymentAttempt, createSandboxPaymentAttempt,
} from '../lib/checkout';
import type { PaymentAttempt } from '../lib/checkout';

const buttonClass = 'rounded border border-gray-300 bg-white px-4 py-2 text-gray-900 disabled:cursor-not-allowed disabled:opacity-50';

interface PaymentActionPanelProps {
  orderId: number;
  initialAttempt: PaymentAttempt | null;
  onOrderUpdated?: () => void;
}

export function PaymentActionPanel({ orderId, initialAttempt, onOrderUpdated }: PaymentActionPanelProps) {
  const { getToken } = useAuthContext();
  const [overrideAttempt, setOverrideAttempt] = useState<PaymentAttempt | null>(null);
  const [mockResult, setMockResult] = useState<'SUCCESS' | 'FAILED' | null>(null);

  const activeAttempt = overrideAttempt ?? initialAttempt;

  const mockPayment = useMutation({
    mutationFn: ({ paymentId, result }: { paymentId: number; result: 'SUCCESS' | 'FAILED' }) =>
      completeMockPayment(getToken, paymentId, result),
    onSuccess: (_, variables) => {
      setMockResult(variables.result);
      if (variables.result === 'SUCCESS') {
        onOrderUpdated?.();
      }
    },
  });

  const retryPayment = useMutation({
    mutationFn: () => createSandboxPaymentAttempt(getToken, orderId),
    onSuccess: attempt => {
      setMockResult(null);
      setOverrideAttempt(attempt);
      if (attempt.redirectUrl) {
        window.location.assign(attempt.redirectUrl);
      }
    },
  });

  const codPayment = useMutation({
    mutationFn: () => createCodPaymentAttempt(getToken, orderId),
    onSuccess: attempt => {
      setMockResult(null);
      setOverrideAttempt(attempt);
      onOrderUpdated?.();
    },
  });

  const actionError = mockPayment.error ?? retryPayment.error ?? codPayment.error;
  const busy = mockPayment.isPending || retryPayment.isPending || codPayment.isPending;

  if (activeAttempt?.provider === 'MOCK_GATEWAY') {
    return (
      <div className="space-y-3 rounded border border-amber-300 bg-amber-50 p-4">
        <p>Sandbox hiện không khả dụng. Bạn có thể mô phỏng kết quả thanh toán để tiếp tục.</p>
        {mockResult && (
          <p role="status">
            Kết quả mô phỏng: {mockResult === 'SUCCESS' ? 'thành công' : 'thất bại'}.
          </p>
        )}
        {mockResult === null && (
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={() => mockPayment.mutate({ paymentId: activeAttempt.paymentId, result: 'SUCCESS' })}
            >
              Mô phỏng thanh toán thành công
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={() => mockPayment.mutate({ paymentId: activeAttempt.paymentId, result: 'FAILED' })}
            >
              Mô phỏng thanh toán thất bại
            </button>
          </div>
        )}
        {mockResult === 'FAILED' && (
          <div className="flex flex-wrap gap-3">
            <button type="button" className={buttonClass} disabled={busy} onClick={() => retryPayment.mutate()}>
              Thử lại thanh toán
            </button>
            <button type="button" className={buttonClass} disabled={busy} onClick={() => codPayment.mutate()}>
              Chuyển sang thanh toán khi nhận hàng (COD)
            </button>
          </div>
        )}
        {actionError && <p role="alert" className="text-sm text-red-700">{checkoutError(actionError)}</p>}
      </div>
    );
  }

  if (activeAttempt?.provider === 'VNPAY_SANDBOX') {
    return (
      <div className="space-y-2">
        <p>Đang chuyển đến cổng thanh toán Sandbox...</p>
        {activeAttempt.redirectUrl && (
          <a className="inline-block underline" href={activeAttempt.redirectUrl}>
            Mở cổng thanh toán Sandbox
          </a>
        )}
      </div>
    );
  }

  if (activeAttempt?.provider === 'COD') {
    return <p>Đơn hàng COD đã được ghi nhận. Nhân viên sẽ xác nhận đơn hàng.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3">
        <button type="button" className={buttonClass} disabled={busy} onClick={() => retryPayment.mutate()}>
          Thử lại thanh toán Sandbox
        </button>
        <button type="button" className={buttonClass} disabled={busy} onClick={() => codPayment.mutate()}>
          Chuyển sang thanh toán khi nhận hàng (COD)
        </button>
      </div>
      {actionError && <p role="alert" className="text-sm text-red-700">{checkoutError(actionError)}</p>}
    </div>
  );
}
