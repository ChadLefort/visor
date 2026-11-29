import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const SITE_BUILD_ENV = 'VISOR_SITE_BUILD';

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
