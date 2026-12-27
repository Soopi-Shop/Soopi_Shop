export type ToastKind = 'success' | 'error';

export interface ToastAction {
  label: string;
  to: string;
}

export interface ToastInput {
  kind: ToastKind;
  text: string;
  action?: ToastAction;
  onDismiss?: (id: number) => void;
}

export interface ToastItem {
  readonly id: number;
  readonly kind: ToastKind;
  readonly text: string;
  readonly action?: ToastAction;
  readonly revision: number;
}

const MAX_TOASTS = 3;

let nextId = 0;
let toasts: readonly ToastItem[] = [];
const dismissCallbacks = new Map<number, Array<(id: number) => void>>();
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function invokeDismiss(id: number) {
  const callbacks = dismissCallbacks.get(id);
  if (!callbacks) return;
  dismissCallbacks.delete(id);
  for (const cb of callbacks) {
    cb(id);
  }
}

export function showToast(input: ToastInput): number {
  const existingIndex = toasts.findIndex(
    (item) => item.kind === input.kind && item.text === input.text,
  );

  if (existingIndex !== -1) {
    const existing = toasts[existingIndex];
    const updated: ToastItem = {
      ...existing,
      action: input.action !== undefined ? input.action : existing.action,
      revision: existing.revision + 1,
    };
    if (input.onDismiss) {
      const existingCallbacks = dismissCallbacks.get(existing.id);
      if (existingCallbacks) {
        existingCallbacks.push(input.onDismiss);
      } else {
        dismissCallbacks.set(existing.id, [input.onDismiss]);
      }
    }
    const next = toasts.slice();
    next[existingIndex] = updated;
    toasts = next;
    notify();
    return existing.id;
  }

  nextId += 1;
  const id = nextId;
  const item: ToastItem = {
    id,
    kind: input.kind,
    text: input.text,
    ...(input.action ? { action: input.action } : {}),
    revision: 1,
  };
  if (input.onDismiss) {
    dismissCallbacks.set(id, [input.onDismiss]);
  }

  const combined = [...toasts, item];
  const overflow = combined.length - MAX_TOASTS;
  const evicted = overflow > 0 ? combined.slice(0, overflow) : [];
  toasts = overflow > 0 ? combined.slice(overflow) : combined;

  for (const dropped of evicted) {
    invokeDismiss(dropped.id);
  }

  notify();
  return id;
}

export function dismissToast(id: number): void {
  const exists = toasts.some((item) => item.id === id);
  if (!exists) return;
  toasts = toasts.filter((item) => item.id !== id);
  invokeDismiss(id);
  notify();
}

export function clearToasts(): void {
  if (toasts.length === 0) return;
  const cleared = toasts;
  toasts = [];
  for (const item of cleared) {
    invokeDismiss(item.id);
  }
  notify();
}

export function getToasts(): readonly ToastItem[] {
  return toasts;
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
