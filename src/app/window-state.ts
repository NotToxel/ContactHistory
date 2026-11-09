import { api } from '../lib/ipc';
import type { AppModel } from './model.svelte';

export function observeWindowState(app: Pick<AppModel, 'appWindow' | 'isMaximized'>): () => void {
  let disposed = false;
  let revision = 0;
  let unlisten: (() => void) | undefined;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;

  async function refresh(): Promise<void> {
    const currentRevision = ++revision;
    try {
      const maximized = await api.winIsMaximized().catch(() => app.appWindow.isMaximized());
      if (!disposed && currentRevision === revision) app.isMaximized = maximized;
    } catch {
      /* Window controls can be unavailable outside the desktop shell. */
    }
  }

  void app.appWindow
    .onResized(() => {
      // Native resize events arrive continuously during dragging. Query the final
      // maximize state once the burst settles, rather than making an IPC per event.
      revision++;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => void refresh(), 50);
    })
    .then((unsubscribe) => {
      if (disposed) unsubscribe();
      else {
        unlisten = unsubscribe;
        void refresh();
      }
    })
    .catch(() => {
      if (!disposed) void refresh();
    });

  return () => {
    disposed = true;
    clearTimeout(resizeTimer);
    unlisten?.();
  };
}
