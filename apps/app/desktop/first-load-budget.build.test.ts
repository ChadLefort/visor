import { afterAll, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createBuilder } from 'vite';
import type { Plugin } from 'vite';

import { firstLoadBudget } from './first-load-budget';

const project = join(import.meta.dir, '..');
let outDir = '';

const imports = new Map<string, string[]>();

const readImports: Plugin = {
  name: 'read-imports',
  generateBundle(_options, bundle) {
    for (const item of Object.values(bundle)) {
      if (item.type === 'chunk') imports.set(item.fileName, item.imports);
    }
  },
};

const inCircle = (chunk: string) => {
  const reached = new Set<string>();
  const next = [chunk];

  for (let from = next.pop(); from !== undefined; from = next.pop()) {
    for (const to of imports.get(from) ?? []) {
      if (reached.has(to)) continue;

      reached.add(to);
      next.push(to);
    }
  }

  return reached.has(chunk);
};

afterAll(() => rm(outDir, { recursive: true, force: true }));

// The client build staging the desktop app makes, with its budget check, so a page over its budget
// fails here before it can fail an install. The server build isn't needed to measure the pages.
it('builds every main page within its first-load budget, with no chunks that import each other', async () => {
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
      plugins: [firstLoadBudget(), readImports],
      environments: { client: { build: { outDir, sourcemap: false, emptyOutDir: true } } },
    });

    await builder.build(builder.environments.client);
  } finally {
    if (runner === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = runner;
  }

  // oxlint-disable-next-line visor/comments -- the browser runs one side of an ES module cycle first
  // Pages that load such chunks in another order crash, as a value isn't there yet.
  expect([...imports.keys()].filter(inCircle)).toEqual([]);
}, 240_000);
