import { afterAll, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  buildFixturePages,
  BUILDS_ENV,
  builtPage,
  findFixturePages,
} from './browser-builds.fixture';

const ROOT = join(import.meta.dir, '../../../..');
const HARNESS = 'packages/testing/src/browser/browser-harness.fixture.ts';
const SPLIT = 'apps/app/src/web/code/CodeSplit.fixture.tsx';

const SAME_STYLES = [
  'packages/ui/src/forms/UnitNumberField.fixture.tsx',
  'packages/ui/src/controls/Button.fixture.tsx',
];

const directory = await mkdtemp(join(tmpdir(), 'visor-browser-builds-'));
const previous = process.env[BUILDS_ENV];

afterAll(async () => {
  if (previous === undefined) delete process.env[BUILDS_ENV];
  else process.env[BUILDS_ENV] = previous;

  await rm(directory, { recursive: true, force: true });
});

test('the pages are the ones browser tests open, not paths they run or examples in comments', async () => {
  const pages = await findFixturePages();

  expect(pages).toContain(HARNESS);
  expect(pages).toContain(SPLIT);
  expect(pages).not.toContain('apps/app/src/web/code/copilot-server.fixture.ts');
  expect(pages).not.toContain('packages/testing/src/Thing.fixture.tsx');
});

test('built pages are served from the manifest, with their own stand-ins, and others fail', async () => {
  await buildFixturePages(directory, [HARNESS, SPLIT, ...SAME_STYLES]);
  process.env[BUILDS_ENV] = directory;

  const split = builtPage(join(ROOT, SPLIT));

  expect(builtPage(join(ROOT, HARNESS)).script).toBe(HARNESS.replace(/\.ts$/, '.js'));
  expect(await Bun.file(join(directory, 'files', split.script)).text()).toContain(
    'data-terminal-host',
  );
  expect(split.styles.length).toBeGreaterThan(0);

  for (const page of SAME_STYLES) {
    for (const style of builtPage(join(ROOT, page)).styles) {
      expect(await Bun.file(join(directory, 'files', style)).exists()).toBe(true);
    }
  }

  expect(SAME_STYLES.map((page) => builtPage(join(ROOT, page)).styles.length)).toEqual([1, 1]);
  expect(() => builtPage(join(ROOT, 'packages/ui/src/Missing.fixture.tsx'))).toThrow(
    /packages\/ui\/src\/Missing\.fixture\.tsx wasn't built before the run/,
  );
});
