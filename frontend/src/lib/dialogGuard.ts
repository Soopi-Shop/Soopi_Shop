export function guardParentDialogCancel(element: HTMLElement | null): void {
  const parentDialog = element?.closest('dialog');
  if (!parentDialog) return;

  const preventCancel = (cancelEvent: Event) => {
    cancelEvent.preventDefault();
  };

  parentDialog.addEventListener('cancel', preventCancel, { capture: true, once: true });
  const timer = setTimeout(() => {
    parentDialog.removeEventListener('cancel', preventCancel, { capture: true });
  }, 0);
  const handle = timer as unknown as { unref?: () => void };
  if (typeof handle?.unref === 'function') {
    handle.unref();
  }
}
