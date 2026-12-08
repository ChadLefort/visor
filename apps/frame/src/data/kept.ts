import type { FrameState, FrameStore } from './store';

const KEPT = ['paused', 'awake', 'nightNow'] as const;

type Kept = (typeof KEPT)[number];

const KEYS: Record<Kept, string> = {
  paused: 'visor-frame-paused',
  awake: 'visor-frame-awake',
  nightNow: 'visor-frame-night-now',
};

const read = (key: Kept) => {
  try {
    return localStorage.getItem(KEYS[key]);
  } catch {
    return null;
  }
};

export const keptState = (): Pick<FrameState, Kept> => ({
  paused: read('paused') === '1',
  awake: read('awake') === '1' || undefined,
  nightNow: read('nightNow') === '1' || undefined,
});

export const keepState = (store: FrameStore) => {
  for (const key of KEPT) {
    store.subscribe(key, () => {
      const value = store.get(key);

      try {
        if (value) localStorage.setItem(KEYS[key], '1');
        else localStorage.removeItem(KEYS[key]);
      } catch {
        // The store still holds it for now.
      }
    });
  }
};
