import { useSyncExternalStore } from 'react';

const watchVisibility = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed);

  return () => document.removeEventListener('visibilitychange', changed);
};

const isVisible = () => document.visibilityState === 'visible';

export const usePageVisible = () => useSyncExternalStore(watchVisibility, isVisible, () => false);
