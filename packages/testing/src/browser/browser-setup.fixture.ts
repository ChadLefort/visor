import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildFixturePages, BUILDS_ENV } from './browser-builds.fixture';

export default async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-browser-builds-'));

  process.env[BUILDS_ENV] = directory;

  try {
    await buildFixturePages(directory);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }

  return () => rm(directory, { recursive: true, force: true });
};
