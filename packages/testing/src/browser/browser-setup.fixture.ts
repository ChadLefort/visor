import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildFixturePages, BUILDS_ENV } from './browser-builds.fixture';

export default async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-browser-builds-'));

  process.env[BUILDS_ENV] = folder;

  try {
    await buildFixturePages(folder);
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }

  return () => rm(folder, { recursive: true, force: true });
};
