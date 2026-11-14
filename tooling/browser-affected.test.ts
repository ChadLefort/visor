import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { affectedBrowserTests, affectedOptions, runsEveryBrowserTest } from './browser-affected';

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

// A small repository: one test that opens a page through a helper, and one that stands alone.
const repository = async (files: Record<string, string>) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-browser-affected-')));

  folders.push(root);

  for (const [file, source] of Object.entries(files)) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), source);
  }

  return root;
};

const FILES = {
  'web/Thing.browser.ts': "import { openThing } from './thing-page.fixture';\nopenThing();\n",
  'web/thing-page.fixture.ts':
    "export const openThing = () => new URL('./Thing.fixture.tsx', import.meta.url);\n",
  'web/Thing.fixture.tsx': "import { Thing } from './Thing';\nexport const page = <Thing />;\n",
  'web/Thing.plugins.fixture.ts': 'export default [];\n',
  'web/Thing.tsx':
    "import './thing.css';\nimport type { Shape } from './shape';\nexport const Thing = () => null;\n",
  'web/thing.css': "@import './base.css';\n.thing { color: red; }\n",
  'web/base.css': ':root { color: blue; }\n',
  'web/shape.ts': 'export type Shape = { sides: number };\n',
  'web/Other.browser.ts': "import { helper } from './other';\nhelper();\n",
  'web/other.ts': 'export const helper = () => 1;\n',
  'apps/site/src/site.browser.ts': 'export {};\n',
  'apps/site/src/Page.tsx': 'export const Page = () => null;\n',
  'packages/ui/src/button.ts': 'export const button = 1;\n',
};

const TESTS = ['web/Thing.browser.ts', 'web/Other.browser.ts', 'apps/site/src/site.browser.ts'];

it('finds a test through the page it opens, the page named by a helper, and what the page imports', async () => {
  const root = await repository(FILES);
  const affected = (changed: string[]) => affectedBrowserTests(root, TESTS, changed);

  expect(affected(['web/Thing.tsx'])).toEqual(['web/Thing.browser.ts']);
  expect(affected(['web/Thing.fixture.tsx'])).toEqual(['web/Thing.browser.ts']);
  expect(affected(['web/thing-page.fixture.ts'])).toEqual(['web/Thing.browser.ts']);
  // A stylesheet a stylesheet imports, and the stand-ins built into the page.
  expect(affected(['web/base.css'])).toEqual(['web/Thing.browser.ts']);
  expect(affected(['web/Thing.plugins.fixture.ts'])).toEqual(['web/Thing.browser.ts']);
  expect(affected(['web/other.ts'])).toEqual(['web/Other.browser.ts']);
  expect(affected(['web/Thing.browser.ts', 'web/other.ts'])).toEqual(TESTS.slice(0, 2));
});

it('leaves out a test nothing changed reaches', async () => {
  const root = await repository(FILES);

  expect(affectedBrowserTests(root, TESTS, ['README.md', 'server/route.ts'])).toEqual([]);
  // A type alone changes nothing a page runs.
  expect(affectedBrowserTests(root, TESTS, ['web/shape.ts'])).toEqual([]);
});

it("runs a built app's tests when the app or any package changed", async () => {
  const root = await repository(FILES);

  expect(affectedBrowserTests(root, TESTS, ['apps/site/src/Page.tsx'])).toEqual([
    'apps/site/src/site.browser.ts',
  ]);
  expect(affectedBrowserTests(root, TESTS, ['packages/ui/src/button.ts'])).toEqual([
    'apps/site/src/site.browser.ts',
  ]);
});

it("reads the base first, main unless named, and passes Playwright's flags on", () => {
  expect(affectedOptions([])).toEqual({ base: 'main', flags: [] });
  expect(affectedOptions(['origin/main', '--shard=1/2'])).toEqual({
    base: 'origin/main',
    flags: ['--shard=1/2'],
  });
  expect(affectedOptions(['--list'])).toEqual({ base: 'main', flags: ['--list'] });
});

it('names the changed files every browser test depends on without importing them', () => {
  expect(
    runsEveryBrowserTest([
      'bun.lock',
      'apps/app/tsconfig.json',
      'playwright.config.ts',
      'tooling/playwright-shared.ts',
      'packages/testing/src/browser-builds.fixture.ts',
    ]),
  ).toHaveLength(5);
  expect(
    runsEveryBrowserTest(['tooling/test-lanes.ts', 'package.json', 'playwright.e2e.config.ts']),
  ).toEqual([]);
});
