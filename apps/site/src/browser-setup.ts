import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Where the run's Astro build is, for the site's browser tests. */
export const SITE_BUILD_ENV = 'VISOR_SITE_BUILD';

/**
 * Playwright's global setup for the site: the real Astro build, made once before any test runs,
 * into a folder every worker reads from the environment it inherits, deleted when the run ends.
 */
export default async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-site-'));

  try {
    await Bun.$`bun --bun astro build --force --outDir ${folder}`
      .cwd(join(import.meta.dir, '..'))
      .env({ ...process.env, ASTRO_TELEMETRY_DISABLED: '1' })
      .quiet();
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }

  process.env[SITE_BUILD_ENV] = folder;

  return () => rm(folder, { recursive: true, force: true });
};
