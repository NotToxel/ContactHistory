import { open } from '@tauri-apps/plugin-dialog';
// Keep keyboard focus inside open dialogs and restore it to their trigger.
export function focusDialog(node: HTMLElement): { destroy(): void } {
  const previous = document.activeElement;
  const focusable = () =>
    [
      ...node.querySelectorAll<HTMLElement>(
        'button, input, select, textarea, a[href], summary, [contenteditable], [tabindex]',
      ),
    ]
      .filter(
        (el) =>
          (el.tabIndex >= 0 || (el.isContentEditable && !el.hasAttribute('tabindex'))) &&
          !el.matches(':disabled') &&
          !el.closest('[inert]') &&
          el.getClientRects().length &&
          getComputedStyle(el).visibility === 'visible',
      )
      .sort(
        (a, b) =>
          (a.tabIndex > 0 ? a.tabIndex : Infinity) - (b.tabIndex > 0 ? b.tabIndex : Infinity),
      );
  queueMicrotask(() => {
    if (node.isConnected && !node.contains(document.activeElement)) {
      (focusable()[0] ?? node).focus();
    }
  });
  const trap = (event: KeyboardEvent) => {
    if (event.key !== 'Tab') return;
    const items = focusable();
    const first = items[0],
      last = items[items.length - 1];
    if (!first) {
      event.preventDefault();
      node.focus();
    } else if (
      event.shiftKey &&
      (document.activeElement === first || !items.includes(document.activeElement as HTMLElement))
    ) {
      event.preventDefault();
      last?.focus();
    } else if (
      !event.shiftKey &&
      (document.activeElement === last || !items.includes(document.activeElement as HTMLElement))
    ) {
      event.preventDefault();
      first?.focus();
    }
  };
  node.addEventListener('keydown', trap);
  return {
    destroy() {
      node.removeEventListener('keydown', trap);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    },
  };
}
