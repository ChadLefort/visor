import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The wall frame's app, from the repository's root. */
export const FRAME_APP = 'apps/frame';

/** Where a checkout builds the wall frame's page, which its backends serve at `/frame/`. */
export const FRAME_PAGE_ROOT = join(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..'),
  FRAME_APP,
  'dist',
);
