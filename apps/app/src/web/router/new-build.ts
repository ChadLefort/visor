import { isRecord } from '@visor/shared/json-shape';

// A window left open across an update still asks for the old build's hashed files, which are gone,
// so trying the same import again can't work. Reloading the page brings the new build.

const RELOADED_AT = 'visorReloadedAt';
// Long enough for a reloaded page to load what failed again, so a file missing from the new build
// too shows its error rather than reloading forever.
const RELOAD_WINDOW_MS = 30_000;

// Chrome, Firefox, Safari and Vite's own CSS preload say it their own way.
const CHUNK_ERRORS = [
  'Failed to fetch dynamically imported module',
  'error loading dynamically imported module',
  'Importing a module script failed',
  'Unable to preload CSS',
];

/** Whether the error is a file of the build failing to load, rather than code that threw. */
export const isChunkLoadError = (error: unknown) =>
  error instanceof Error && CHUNK_ERRORS.some((text) => error.message.includes(text));

// Kept in the history entry, which a reload keeps and every other window and tab doesn't share.
const reloadedRecently = () => {
  const state: unknown = window.history.state;
  const at = isRecord(state) ? state[RELOADED_AT] : undefined;

  return typeof at === 'number' && Date.now() - at < RELOAD_WINDOW_MS;
};

const reloadForNewBuild = () => {
  if (reloadedRecently()) return;

  const state: unknown = window.history.state;

  window.history.replaceState({ ...(isRecord(state) ? state : {}), [RELOADED_AT]: Date.now() }, '');
  window.location.reload();
};

/** Reloads the page when one of the build's files fails to load, as Vite reports it. */
export const watchChunkLoads = () => {
  if (typeof window === 'undefined') return;

  window.addEventListener('vite:preloadError', (event) => {
    if (isChunkLoadError('payload' in event ? event.payload : undefined)) reloadForNewBuild();
  });
};
