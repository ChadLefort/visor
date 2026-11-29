import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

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

export const isChunkLoadError = (error: unknown) =>
  error instanceof Error && CHUNK_ERRORS.some((text) => error.message.includes(text));

const ReloadedSchema = z.object({ [RELOADED_AT]: z.number() });
const HistoryStateSchema = z.catch(JsonObjectSchema, () => ({}));

// Kept in the history entry, which a reload keeps and every other window and tab doesn't share.
const reloadedRecently = () => {
  const state = z.safeParse(ReloadedSchema, window.history.state);

  return state.success && Date.now() - state.data[RELOADED_AT] < RELOAD_WINDOW_MS;
};

const reloadForNewBuild = () => {
  if (reloadedRecently()) return;

  const state = z.parse(HistoryStateSchema, window.history.state);

  window.history.replaceState({ ...state, [RELOADED_AT]: Date.now() }, '');
  window.location.reload();
};

export const watchChunkLoads = () => {
  if (typeof window === 'undefined') return;

  window.addEventListener('vite:preloadError', (event) => {
    if (isChunkLoadError('payload' in event ? event.payload : undefined)) reloadForNewBuild();
  });
};
