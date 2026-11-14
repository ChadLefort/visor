import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildFrame } from './build/bundle';

/** Where the run's build of the frame is, for the frame's browser tests. */
export const FRAME_BUILD_ENV = 'VISOR_FRAME_BUILD';

/**
 * Playwright's global setup for the frame: the production build, made once before any test runs,
 * into a folder every worker reads from the environment it inherits, deleted when the run ends.
 */
export default async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-frame-'));

  try {
    await buildFrame(folder);
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }

  process.env[FRAME_BUILD_ENV] = folder;

  return () => rm(folder, { recursive: true, force: true });
};
