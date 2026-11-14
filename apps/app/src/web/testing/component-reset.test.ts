import { expect, it } from 'bun:test';
import { fileURLToPath } from 'node:url';

import { runBun } from '@/lib/bun-child.fixture';

// The repository root, whose bunfig.toml preloads the test setup.
const root = fileURLToPath(new URL('../../../../..', import.meta.url));

// One plain `bun test` run keeps one global and module registry for every file it runs, so what
// one component file leaves behind would reach the next unless the preload resets it.
it('starts each component file clean when one process runs several', async () => {
  const { status, output } = await runBun(
    [
      'test',
      fileURLToPath(new URL('./reset-first.fixture.tsx', import.meta.url)),
      fileURLToPath(new URL('./reset-second.fixture.tsx', import.meta.url)),
    ],
    { ...process.env },
    root,
  );

  expect(output).toContain(' 3 pass');
  expect(status).toBe(0);
});

// `@internationalized/date` keeps the zone it first reads, so a render's zone has to reach it too.
it('gives each component file the zone it renders in when one process runs several', async () => {
  const { status, output } = await runBun(
    [
      'test',
      fileURLToPath(new URL('./zone-first.fixture.tsx', import.meta.url)),
      fileURLToPath(new URL('./zone-second.fixture.tsx', import.meta.url)),
    ],
    { ...process.env, TZ: 'UTC' },
    root,
  );

  expect(output).toContain(' 2 pass');
  expect(status).toBe(0);
});
