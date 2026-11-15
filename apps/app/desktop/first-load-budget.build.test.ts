import { afterAll, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createBuilder } from 'vite';

import { firstLoadBudget } from './first-load-budget';

const project = join(import.meta.dir, '..');
let outDir = '';

afterAll(() => rm(outDir, { recursive: true, force: true }));

// The client build staging the desktop app makes, with its budget check, so a page over its budget
// fails here before it can fail an install. The server build isn't needed to measure the pages.
it('builds every main page within its first-load budget', async () => {
  outDir = await mkdtemp(join(tmpdir(), 'visor-first-load-'));

  const runner = process.env.NODE_ENV;

  // The runner's NODE_ENV is `test`, which would build React's development code.
  process.env.NODE_ENV = 'production';

  try {
    const builder = await createBuilder({
      root: project,
      configFile: join(project, 'vite.config.ts'),
      configLoader: 'native',
      mode: 'production',
      logLevel: 'warn',
      plugins: [firstLoadBudget()],
      environments: { client: { build: { outDir, sourcemap: false, emptyOutDir: true } } },
    });

    await builder.build(builder.environments.client);
  } finally {
    if (runner === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = runner;
  }
}, 240_000);
