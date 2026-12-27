import { join, resolve } from 'node:path';

export const FRAME_APP = 'apps/frame';

export const FRAME_PAGE_ROOT = join(
  resolve(import.meta.dirname, '../../../../..'),
  FRAME_APP,
  'dist',
);
