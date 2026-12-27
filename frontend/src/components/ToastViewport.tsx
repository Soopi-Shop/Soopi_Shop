import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { dismissToast, getToasts, subscribeToasts } from '../lib/toast';
import type { ToastItem } from '../lib/toast';

const SUCCESS_DURATION_MS = 4000;
const ERROR_DURATION_MS = 8000;
const EMPTY_TOASTS: readonly ToastItem[] = [];
const getServerToasts = () => EMPTY_TOASTS;

function unrefTimer(timer: ReturnType<typeof setTimeout>) {
  const handle = timer as unknown as { unref?: () => void };
  if (typeof handle?.unref === 'function') {
    handle.unref();
  }
}

function ToastCard({ toast }: { toast: ToastItem }) {
  const duration = toast.kind === 'error' ? ERROR_DURATION_MS : SUCCESS_DURATION_MS;
  const remainingRef = useRef(duration);
  const startedAtRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoveredRef = useRef(false);
  const focusedRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    clearTimer();
    if (hoveredRef.current || focusedRef.current) return;
    const delay = Math.max(0, remainingRef.current);
    startedAtRef.current = Date.now();
    const id = setTimeout(() => {
      timerRef.current = null;
      startedAtRef.current = null;
      dismissToast(toast.id);
    }, delay);
    unrefTimer(id);
    timerRef.current = id;
  }, [clearTimer, toast.id]);

  const pauseTimer = useCallback(() => {
    if (timerRef.current !== null && startedAtRef.current !== null) {
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
      startedAtRef.current = null;
      clearTimer();
    }
  }, [clearTimer]);

  useEffect(() => {
    remainingRef.current = duration;
    startTimer();
    return () => {
      clearTimer();
      startedAtRef.current = null;
    };
  }, [clearTimer, duration, startTimer, toast.revision]);

  const handleDismiss = () => {
    clearTimer();
    dismissToast(toast.id);
  };

  return (
    <div
      role={toast.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => {
        hoveredRef.current = true;
        pauseTimer();
      }}
      onMouseLeave={() => {
        hoveredRef.current = false;
        startTimer();
      }}
      onFocus={() => {
        focusedRef.current = true;
        pauseTimer();
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        focusedRef.current = false;
        startTimer();
      }}
      className="toast-enter pointer-events-auto flex w-full max-w-[380px] items-start gap-3 rounded-xl bg-zinc-950 px-4 py-3 text-sm text-white shadow-lg"
    >
      {toast.kind === 'success' ? (
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 10.5 3.5 3.5 7.5-8" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="mt-0.5 h-4 w-4 shrink-0 text-red-400"
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="7.5" />
          <path strokeLinecap="round" d="M10 6.5v4" />
          <circle cx="10" cy="13.5" r="0.75" fill="currentColor" stroke="none" />
        </svg>
      )}

      <div className="min-w-0 flex-1 break-words leading-5">
        <span>{toast.text}</span>
        {toast.action && (
          <>
            {' '}
            <Link
              to={toast.action.to}
              onClick={handleDismiss}
              className="font-semibold text-white underline underline-offset-2 transition hover:text-zinc-200 focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {toast.action.label}
            </Link>
          </>
        )}
      </div>

      <button
        type="button"
        aria-label="Đóng thông báo"
        onClick={handleDismiss}
        className="-mr-1 -mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-800 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="h-4 w-4"
          aria-hidden="true"
        >
          <path strokeLinecap="round" d="M5 5l10 10M15 5 5 15" />
        </svg>
      </button>
    </div>
  );
}

export function ToastViewport() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getServerToasts);
  if (toasts.length === 0) return null;

  return (
    <div
      data-toast-viewport=""
      className="pointer-events-none fixed top-4 right-3 left-3 z-[60] flex flex-col items-end gap-2 sm:left-auto sm:right-4 sm:w-full sm:max-w-[380px]"
    >
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
