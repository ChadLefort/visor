import { afterAll, afterEach, beforeAll, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CHAMBER_GRID_FIX } from './script';
import { createDemoRepository } from './workspace';

// Tests have no Git identity of their own; the demo's commit takes one from the environment.
const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

let repository = '';

beforeAll(() => {
  Object.assign(process.env, IDENTITY);
});

afterAll(() => {
  for (const name of Object.keys(IDENTITY)) delete process.env[name];
});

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
