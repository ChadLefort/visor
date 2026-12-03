import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildFrame } from './build/bundle';

export const FRAME_BUILD_ENV = 'VISOR_FRAME_BUILD';

// oxlint-disable-next-line visor/comments
/**
 * Playwright's global setup for the frame: the production build, made once before any test runs,
 * into a directory every worker reads from the environment it inherits, deleted when the run ends.
 */
export default async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-frame-'));

  try {
    await buildFrame(directory);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }

  process.env[FRAME_BUILD_ENV] = directory;

  return () => rm(directory, { recursive: true, force: true });
};
