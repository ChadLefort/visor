import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { CodeChanges } from '@visor/shared/code/code';

import { createCodeFinders } from './finders';

// The rest of the Code tests stand in FFF's watcher. This one runs FFF's own, end to end, in the
// heavy lane so the native watcher it holds lives in a process of its own.
const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

it('hears a real change in a real directory through FFF’s own watcher', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-fff-watch-')));

  cleanups.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'src/app.ts'), 'export const answer = 42;\n');
  Bun.spawnSync(['git', 'init', '-q'], { cwd: root });

  const finders = createCodeFinders();

  cleanups.push(finders.close);

  const watch = await finders.changes(root);
  const heard = Promise.withResolvers<CodeChanges>();

  cleanups.push(watch({ change: (changes) => heard.resolve(changes), ended: () => {} }));

  // A native watcher can take a moment to start listening, and would miss one write made at once.
  // So the file keeps changing until a change is heard.
  let answer = 43;

  const writing = setInterval(() => {
    void writeFile(join(root, 'src/app.ts'), `export const answer = ${answer++};\n`);
  }, 100);

  cleanups.push(() => clearInterval(writing));

  expect((await heard.promise).changed).toContain('src/app.ts');
});
