import { persistedStore } from '@visor/ui/state/persisted';
import { useSyncExternalStore } from 'react';
import * as z from 'zod/mini';

const REDUCE = '(prefers-reduced-motion: reduce)';

export const motion = persistedStore<{ paused: boolean }>({
  key: 'visor:site:motion',
  defaults: { paused: false },
  schema: z.object({ paused: z.optional(z.boolean()) }),
});

const subscribe = (onChange: () => void) => {
  const query = matchMedia(REDUCE);
  const unsubscribe = motion.subscribe(onChange);

  query.addEventListener('change', onChange);

  return () => {
    unsubscribe();
    query.removeEventListener('change', onChange);
  };
};

// oxlint-disable-next-line visor/comments -- React compares the first client render with the static page
/**
 * Whether the page holds still, because the visitor's system asks for reduced motion or they paused
 * it here. The static page renders as if not, and hydration matches it before the first client
 * render takes the real value.
 */
export const useStill = () =>
  useSyncExternalStore(
    subscribe,
    () => motion.getState().paused || matchMedia(REDUCE).matches,
    () => false,
  );
