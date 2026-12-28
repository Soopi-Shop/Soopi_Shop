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
      role={toast.kind === 'error' ? 'alert' : undefined}
      data-toast-kind={toast.kind}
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
  const viewportRef = useRef<HTMLDivElement>(null);
  const isPopoverOpenRef = useRef(false);
  const prevRevisionsRef = useRef<Map<number, number>>(new Map());

  useEffect(() => {
    const el = viewportRef.current;
    const prevRevisions = prevRevisionsRef.current;
    const hasNewToast = toasts.some((toast) => prevRevisions.get(toast.id) !== toast.revision);
    const nextRevisions = new Map<number, number>();
    for (const toast of toasts) {
      nextRevisions.set(toast.id, toast.revision);
    }
    prevRevisionsRef.current = nextRevisions;

    if (!el) return;
    const canShow = typeof el.showPopover === 'function';
    const canHide = typeof el.hidePopover === 'function';

    if (toasts.length === 0) {
      if (isPopoverOpenRef.current && canHide) {
        try {
          el.hidePopover();
        } catch {
          // Bỏ qua nếu popover đã đóng.
        }
      }
      isPopoverOpenRef.current = false;
      return;
    }

    const hasOpenDialog = Boolean(document.querySelector('dialog[open]'));
    if (hasNewToast && hasOpenDialog && isPopoverOpenRef.current) {
      if (canHide) {
        try {
          el.hidePopover();
        } catch {
          // Bỏ qua nếu popover chưa mở.
        }
      }
      if (canShow) {
        try {
          el.showPopover();
          isPopoverOpenRef.current = true;
        } catch {
          isPopoverOpenRef.current = false;
        }
      }
      return;
    }

    if (!isPopoverOpenRef.current && canShow) {
      try {
        el.showPopover();
        isPopoverOpenRef.current = true;
      } catch {
        isPopoverOpenRef.current = false;
      }
    }
  }, [toasts]);

  return (
    <div
      ref={viewportRef}
      data-toast-viewport=""
      popover="manual"
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed inset-auto top-4 right-3 bottom-auto left-3 z-[60] m-0 flex w-auto flex-col items-end gap-2 overflow-visible border-0 bg-transparent p-0 text-inherit sm:left-auto sm:right-4 sm:w-full sm:max-w-[380px]"
    >
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
