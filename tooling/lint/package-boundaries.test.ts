import { expect, it } from 'bun:test';
import { fileURLToPath } from 'node:url';

import { inCheckout } from './checkout.fixture';
import { packageOf, packageViolations } from './package-boundaries';

const WORKSPACES = {
  'apps/app': '@visor/app',
  'apps/browser-extension': '@visor/browser-extension',
  'apps/cli': '@visor/cli',
  'apps/frame': '@visor/frame',
  'packages/antigravity': '@visor/antigravity',
  'packages/brand': '@visor/brand',
  'packages/cli-shared': '@visor/cli-shared',
  'packages/design-system': '@visor/design-system',
  'packages/editor': '@visor/editor',
  'packages/frame-shared': '@visor/frame-shared',
  'packages/shared': '@visor/shared',
  'packages/testing': '@visor/testing',
  'packages/ui': '@visor/ui',
};

const declaring = (names: readonly string[]) =>
  Object.fromEntries(names.map((name) => [name, 'workspace:*']));

const manifests = {
  ...Object.fromEntries(
    Object.entries(WORKSPACES).map(([directory, name]) => [
      `${directory}/package.json`,
      JSON.stringify({ name, dependencies: declaring(Object.values(WORKSPACES)) }),
    ]),
  ),
  'apps/site/package.json': JSON.stringify({
    name: '@visor/site',
    dependencies: declaring(['react', 'lucide-react', ...Object.values(WORKSPACES)]),
  }),
};

const violationsOf = (file: string, specifier: string) =>
  inCheckout({ ...manifests, [file]: `import '${specifier}';\n` }, packageViolations);

const AN_APP = 'imports an app';
const HARNESS = 'imports the test harness outside a test';

const notFor = (from: string, target: string) => `imports ${target}, which ${from} may not use`;

it('keeps packages pointing one way, app to editor to testing to ui to brand to shared', () => {
  expect(packageViolations(fileURLToPath(new URL('../..', import.meta.url)))).toEqual([]);
});

it('names the npm package behind an import, not paths or the runtime', () => {
  expect(packageOf('@pierre/diffs/worker/worker.js?worker')).toBe('@pierre/diffs');
  expect(packageOf('shiki/core')).toBe('shiki');
  expect(packageOf('./local')).toBeUndefined();
  expect(packageOf('~/web/app')).toBeUndefined();
  expect(packageOf('node:fs')).toBeUndefined();
  expect(packageOf('bun:test')).toBeUndefined();
  expect(packageOf('bun')).toBeUndefined();
});

it.each([
  ['apps/app/src/server/a.ts', '../../../cli/src/provider', AN_APP],
  ['apps/app/src/server/a.ts', '@visor/cli/src/index', AN_APP],
  [
    'apps/app/src/server/a.ts',
    '@visor/cli-shared/managed/cli',
    notFor('apps/app', 'packages/cli-shared'),
  ],
  ['apps/app/src/web/a.ts', '@visor/browser-extension/src/worker', AN_APP],
  ['apps/browser-extension/src/a.ts', '../../app/src/server/runtime/config', AN_APP],
  ['apps/browser-extension/src/a.ts', '@visor/app/src/server/runtime/config', AN_APP],
  [
    'packages/shared/src/a.ts',
    '../../cli-shared/src/managed/provider',
    notFor('packages/shared', 'packages/cli-shared'),
  ],
  ['packages/ui/src/a.ts', '../../../apps/app/src/web/app', AN_APP],
  ['packages/brand/src/a.ts', '../../../apps/site/src/Hero', AN_APP],
  ['packages/design-system/tooling/a.ts', '../../../apps/app/src/web/app', AN_APP],
  ['apps/cli/src/a.ts', '../../app/src/server/runtime/config', AN_APP],
  [
    'packages/cli-shared/src/a.ts',
    '@visor/ui/controls/controls',
    notFor('packages/cli-shared', 'packages/ui'),
  ],
  ['packages/cli-shared/src/a.ts', '@visor/cli/src/index', AN_APP],
  ['apps/cli/src/a.ts', '@visor/testing/eventually.fixture', HARNESS],
])('rejects a workspace boundary crossing from %s to %s', async (file, specifier, rule) => {
  expect(await violationsOf(file, specifier)).toEqual([`${file} ${rule}: ${specifier}`]);
});

it('lets apps use packages, and the CLI share the protocol and its own implementation', async () => {
  for (const [file, specifier] of [
    ['apps/cli/src/a.ts', '@visor/shared/cli/managed-protocol'],
    ['apps/cli/src/a.ts', '@visor/cli-shared/managed/cli'],
    ['packages/cli-shared/src/a.ts', '@visor/shared/cli/managed-protocol'],
    ['packages/cli-shared/src/a.ts', '@visor/brand/intro'],
    ['apps/cli/src/a.test.ts', '@visor/testing/eventually.fixture'],
    ['packages/cli-shared/src/a.test.tsx', '@visor/testing/eventually.fixture'],
    ['apps/app/src/web/a.ts', '@visor/ui/controls/controls'],
    ['apps/app/src/web/a.ts', '~/web/app'],
    ['apps/cli/src/a.ts', '~/server/runtime/config'],
    ['packages/ui/src/a.ts', '~/controls'],
    ['apps/app/src/web/a.ts', '../server/route'],
    ['packages/editor/src/a.ts', '@visor/ui/controls/controls'],
    ['packages/ui/src/a.ts', '@visor/design-system/tokens.json'],
    ['apps/browser-extension/src/a.ts', '@visor/design-system/tokens.json'],
    ['packages/design-system/tooling/a.ts', '@visor/ui/themes/css'],
    ['apps/app/src/web/a.fixture.ts', '../../../browser-extension/build'],
  ] as const) {
    expect(await violationsOf(file, specifier)).toEqual([]);
  }
});

it.each([
  ['apps/site/src/App.tsx', '../../app/src/web/app', AN_APP],
  ['apps/site/src/App.tsx', '../../../tooling/repo', 'reaches out of apps/site'],
  ['apps/site/src/App.tsx', '@visor/cli/src/index', AN_APP],
  ['apps/site/src/App.tsx', 'zod', "imports zod, which apps/site doesn't declare"],
  ['apps/site/src/docs/SiteTitle.astro', '../../../app/src/web/app', AN_APP],
  [
    'apps/site/src/docs/code-themes.ts',
    '@visor/editor/code-view/highlights',
    notFor('apps/site', 'packages/editor'),
  ],
])(
  'keeps the site and docs off the app, the editor, the CLIs and undeclared packages: %s to %s',
  async (file, specifier, rule) => {
    expect(await violationsOf(file, specifier)).toEqual([`${file} ${rule}: ${specifier}`]);
  },
);

it('lets the site use the design system, its own files and its declared packages', async () => {
  for (const [file, specifier] of [
    ['apps/site/src/App.tsx', '@visor/ui/marks/MascotMark'],
    ['apps/site/src/App.tsx', './hero/Hero'],
    ['apps/site/src/App.tsx', '@visor/brand/wordmark'],
    ['apps/site/src/App.tsx', '@visor/design-system/tokens.json'],
    ['apps/site/src/App.tsx', 'react'],
    ['apps/site/src/pages/index.astro', 'astro:assets'],
    ['apps/site/src/docs/Head.astro', '../theme/ThemePicker'],
  ] as const) {
    expect(await violationsOf(file, specifier)).toEqual([]);
  }
});

it.each([
  ['apps/app/src/web/a.tsx', '@visor/testing/render.fixture'],
  ['apps/app/src/server/a.ts', '@visor/testing/browser/chrome'],
  ['apps/browser-extension/src/a.ts', '@visor/testing/browser/browser.fixture'],
  ['apps/site/src/App.tsx', '@visor/testing/browser/browser.fixture'],
  ['packages/ui/src/a.tsx', '@visor/testing/memory-storage.fixture'],
  ['packages/ui/src/a.stories.tsx', '@visor/testing/render.fixture'],
  ['packages/editor/src/a.ts', '../../testing/src/browser.fixture'],
])('keeps the test harness out of what ships: %s to %s', async (file, specifier) => {
  expect(await violationsOf(file, specifier)).toEqual([`${file} ${HARNESS}: ${specifier}`]);
});

it('lets tests, fixtures, test setup and test tooling use the harness, and the harness use UI', async () => {
  for (const [file, specifier] of [
    ['packages/ui/src/a.test.ts', '@visor/testing/memory-storage.fixture'],
    ['packages/ui/src/a.browser.ts', '@visor/testing/browser/browser.fixture'],
    ['packages/editor/src/a-page.fixture.ts', '@visor/testing/browser/browser.fixture'],
    ['apps/app/src/web/a.component.test.tsx', '@visor/testing/render.fixture'],
    ['apps/app/e2e/visual/a.visual.ts', '@visor/testing/browser/chrome'],
    ['apps/app/src/test-setup.ts', '@visor/testing/render.fixture'],
    ['apps/app/src/build/bench/browser.ts', '@visor/testing/browser/chrome'],
    ['apps/site/screenshots/capture.ts', '@visor/testing/browser/chrome'],
    ['packages/testing/src/render.fixture.tsx', '@visor/ui/keys/keymap'],
    ['packages/testing/src/browser/browser.fixture.ts', './browser-server.fixture'],
  ] as const) {
    expect(await violationsOf(file, specifier)).toEqual([]);
  }
});

it.each([
  ['@visor/ui/marks/MascotMark', notFor('apps/frame', 'packages/ui')],
  ['@visor/editor/code-view/highlights', notFor('apps/frame', 'packages/editor')],
  ['@visor/testing/render.fixture', HARNESS],
])(
  'keeps the frame on the contract, the brand and the design system: %s',
  async (specifier, rule) => {
    const file = 'apps/frame/src/App.tsx';

    expect(await violationsOf(file, specifier)).toEqual([`${file} ${rule}: ${specifier}`]);
  },
);

it('lets the frame use the contract, the brand, the design system and, in tests, the harness', async () => {
  for (const [file, specifier] of [
    ['apps/frame/src/data/stream.ts', '@visor/frame-shared/wire/frame'],
    ['apps/frame/src/ui/Mascot.tsx', '@visor/brand/mascot'],
    ['apps/frame/build/tokens.ts', '@visor/design-system/tokens.json'],
    ['apps/frame/src/frame.browser.ts', '@visor/testing/browser/browser.fixture'],
    ['apps/frame/src/testing/frame.fixture.ts', '@visor/testing/browser/browser.fixture'],
    ['apps/frame/src/App.tsx', 'react'],
  ] as const) {
    expect(await violationsOf(file, specifier)).toEqual([]);
  }
});
