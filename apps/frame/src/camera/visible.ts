import { useSyncExternalStore } from 'react';

const watchVisibility = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed);

  return () => document.removeEventListener('visibilitychange', changed);
};

const isVisible = () => document.visibilityState === 'visible';

/** Whether the page is visible rather than behind another app or a screen that's off. */
export const usePageVisible = () => useSyncExternalStore(watchVisibility, isVisible, () => false);
