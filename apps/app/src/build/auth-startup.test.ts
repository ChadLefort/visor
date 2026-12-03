import { afterEach, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { childHome, removeChildHomes, runBun } from '~/lib/processes/bun-child.fixture';

afterEach(removeChildHomes);

it('refuses a missing owner profile before Vite starts a listener or creates a database', async () => {
  const home = await childHome('visor-vite-no-owner-');
  const database = join(home, 'missing/app.sqlite');

  const { status, stdout, stderr } = await runBun(
    [
      '--bun',
      new URL('../../../../node_modules/vite/bin/vite.js', import.meta.url).pathname,
      'dev',
      '--configLoader',
      'native',
    ],
    { HOME: home, USERPROFILE: home, VISOR_DATABASE: database, PATH: process.env.PATH },
    new URL('../..', import.meta.url).pathname,
  );

  expect(status).not.toBe(0);
  expect(stdout).not.toContain('Local:');
  expect(stderr).toContain('Run local owner setup before starting Visor.');
  expect(existsSync(database)).toBe(false);
  expect(existsSync(`${database}.lock`)).toBe(false);
});
