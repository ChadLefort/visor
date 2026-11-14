import type { FrameState, FrameStore } from './store';

// What this frame alone keeps across its reloads, the nightly one included, as its quick controls
// set it. Without storage it lasts until the page reloads.
const KEYS = {
  paused: 'visor-frame-paused',
  awake: 'visor-frame-awake',
  nightNow: 'visor-frame-night-now',
} as const;

type Kept = keyof typeof KEYS;

const read = (key: Kept) => {
  try {
    return localStorage.getItem(KEYS[key]);
  } catch {
    return null;
  }
};

/** This frame's pause, Stay awake while its hour lasts, and the night clock it asked for. */
export const keptState = (now = Date.now()): Pick<FrameState, Kept> => {
  const awake = Number(read('awake'));

  return {
    paused: read('paused') === '1',
    awake: awake > now ? awake : undefined,
    nightNow: read('nightNow') === '1' || undefined,
  };
};

/** Keeps the pause, Stay awake and the night clock in this frame's storage as they change. */
export const keepState = (store: FrameStore) => {
  for (const key of Object.keys(KEYS) as Kept[])
    store.subscribe(key, () => {
      const value = store.get(key);

      try {
        if (value === undefined || value === false) localStorage.removeItem(KEYS[key]);
        else localStorage.setItem(KEYS[key], value === true ? '1' : String(value));
      } catch {
        // The store still holds it for now.
      }
    });
};
