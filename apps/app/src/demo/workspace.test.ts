import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { listWorktrees } from '~/server/repositories/worktrees';

import { CHAMBER_GRID_FIX } from './script';
import { ageDemoWorktrees, createDemoRepository, demoManagedCli } from './workspace';

let repository = '';

afterEach(async () => {
  await rm(repository, { recursive: true, force: true });
});

it('ships the chamber board that TEST-436 fixes, with the bug its scripted edit replaces', async () => {
  repository = await mkdtemp(join(tmpdir(), 'visor-demo-repository-'));
  await createDemoRepository(repository);

  const read = (file: string) => Bun.file(join(repository, file));

  expect(await read('styles/site.css').text()).toContain(CHAMBER_GRID_FIX.oldText);
  expect(await read('chambers.html').text()).toContain('<a href="/chambers" aria-current="page">');
  expect(await read('src/chambers.ts').text()).toContain("if (id === '09') return undefined;");
  expect(await read('src/chambers.test.ts').text()).toContain("from './chambers'");
  expect(await read('designs/chambers-mobile.png').exists()).toBe(true);
});

it("dates its worktrees by the demo's clock, the newest a few hours old", async () => {
  repository = await mkdtemp(join(tmpdir(), 'visor-demo-repository-'));

  const project = join(repository, 'test-chambers');

  await mkdir(project);
  await createDemoRepository(project);

  for (const name of ['TEST-1-first', 'TEST-2-second']) {
    await demoManagedCli().prepare({
      sourceRepo: project,
      root: join(repository, 'worktrees'),
      name,
      branch: name,
      setupFiles: [],
    });
  }

  await ageDemoWorktrees(project, Date.parse('2036-03-03T09:30:00Z'));

  expect((await listWorktrees(project)).map(({ usedAt }) => usedAt)).toEqual([
    '2036-03-03T06:30:00.000Z',
    '2036-03-02T07:30:00.000Z',
  ]);
});
