import { useEffect, useId, useRef } from 'react';
import type { MouseEvent, SyntheticEvent } from 'react';
import { catalogError } from '../lib/catalog';

export interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  tone?: 'danger' | 'default';
  pending?: boolean;
  error?: unknown;
  onConfirm: () => void | Promise<unknown>;
  onCancel: () => void;
}

const cancelButtonClass = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-semibold text-zinc-800 transition hover:border-zinc-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-not-allowed disabled:opacity-50';
const dangerConfirmButtonClass = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-red-600 bg-white px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-not-allowed disabled:opacity-50';
const defaultConfirmButtonClass = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-zinc-950 bg-zinc-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-not-allowed disabled:opacity-50';

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  tone = 'danger',
  pending = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const submittingRef = useRef(false);
  const onCancelRef = useRef(onCancel);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;

    if (dialog && !dialog.open) {
      dialog.showModal();
    }
    cancelButtonRef.current?.focus();

    return () => {
      if (dialog?.open && typeof dialog.close === 'function') {
        dialog.close();
      }
      if (opener && opener.isConnected) {
        opener.focus();
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (!pending) {
        onCancelRef.current();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [pending]);

  const handleDialogCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    if (!pending) {
      onCancel();
    }
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget && !pending) {
      onCancel();
    }
  };

  const handleConfirm = () => {
    if (pending || submittingRef.current) return;
    submittingRef.current = true;
    try {
      const result = onConfirm();
      if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
        (result as PromiseLike<unknown>).then(
          () => { submittingRef.current = false; },
          () => { submittingRef.current = false; },
        );
      } else {
        queueMicrotask(() => { submittingRef.current = false; });
      }
    } catch (err) {
      submittingRef.current = false;
      throw err;
    }
  };

  const errorMessage = error ? (typeof error === 'string' ? error : catalogError(error)) : null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={handleDialogCancel}
      onClick={handleBackdropClick}
      className="m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-[420px] overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-0 text-left text-zinc-950 backdrop:bg-black/40"
    >
      <div className="p-5">
        <h2
          id={titleId}
          className="mt-0! mx-0! mb-4! text-lg! font-bold! tracking-tight! text-zinc-950!"
        >
          {title}
        </h2>
        <p
          id={descriptionId}
          className="m-0! break-words text-sm leading-relaxed text-zinc-600"
        >
          {message}
        </p>
        {errorMessage && (
          <p
            role="alert"
            className="mt-4! mb-0! rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {errorMessage}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelButtonRef}
            type="button"
            disabled={pending}
            onClick={() => {
              if (!pending) onCancel();
            }}
            className={cancelButtonClass}
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={handleConfirm}
            className={tone === 'default' ? defaultConfirmButtonClass : dangerConfirmButtonClass}
          >
            {pending ? 'Đang xử lý...' : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
