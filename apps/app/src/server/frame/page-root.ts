import { join, resolve } from 'node:path';

export const FRAME_APP = 'apps/frame';

/** Where a checkout builds the wall frame's page, which its backends serve at `/frame/`. */
export const FRAME_PAGE_ROOT = join(
  resolve(import.meta.dirname, '../../../../..'),
  FRAME_APP,
  'dist',
);
