import { join } from 'node:path';

import { test } from '@playwright/test';
import { appBuild } from '@visor/testing/browser/browser-builds.fixture';

test('builds the site', async () => {
  await Bun.$`bun --bun astro build --force --outDir ${appBuild('site')}`
    .cwd(join(import.meta.dir, '..'))
    .env({ ...process.env, ASTRO_TELEMETRY_DISABLED: '1' })
    .quiet();
});
