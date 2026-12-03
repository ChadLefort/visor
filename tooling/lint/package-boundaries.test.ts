import { expect, it } from 'bun:test';
import { fileURLToPath } from 'node:url';

import {
  frameImportViolation,
  harnessViolation,
  packageOf,
  packageViolations,
  siteImportViolation,
  workspaceImportViolation,
} from './package-boundaries';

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
  ['apps/app/src/server/a.ts', '../../../cli/src/provider'],
  ['apps/app/src/server/a.ts', '@visor/cli/src/index'],
  ['apps/app/src/server/a.ts', '@visor/cli-shared/managed/cli'],
  ['apps/app/src/web/a.ts', '@visor/browser-extension/src/worker'],
  ['apps/browser-extension/src/a.ts', '../../app/src/server/runtime/config'],
  ['apps/browser-extension/src/a.ts', '@visor/app/src/server/runtime/config'],
  ['packages/shared/src/a.ts', '../../cli-shared/src/managed/provider'],
  ['packages/ui/src/a.ts', '../../../apps/app/src/web/app'],
  ['packages/brand/src/a.ts', '../../../apps/site/src/Hero'],
  ['packages/design-system/tooling/a.ts', '../../../apps/app/src/web/app'],
  ['apps/cli/src/a.ts', '../../app/src/server/runtime/config'],
  ['packages/cli-shared/src/a.ts', '@visor/ui/controls/controls'],
  ['packages/cli-shared/src/a.ts', '@visor/cli/src/index'],
  ['apps/cli/src/a.ts', '@visor/testing/eventually.fixture'],
])('rejects a workspace boundary crossing from %s to %s', (file, specifier) => {
  expect(workspaceImportViolation(file, specifier)).toContain(specifier);
});

it('lets apps use packages, and the CLI share the protocol and its own implementation', () => {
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
    expect(workspaceImportViolation(file, specifier)).toBeUndefined();
  }
});

const siteDeclares = new Set(['react', 'lucide-react']);

it.each([
  ['apps/site/src/App.tsx', '../../app/src/web/app'],
  ['apps/site/src/App.tsx', '@visor/editor/code-view/highlights'],
  ['apps/site/src/App.tsx', '@visor/cli/src/index'],
  ['apps/site/src/App.tsx', 'zod'],
  ['apps/site/src/docs/SiteTitle.astro', '../../../app/src/web/app'],
  ['apps/site/src/docs/code-themes.ts', '@visor/editor/code-view/highlights'],
])(
  'keeps the site and docs off the app, the editor, the CLIs and undeclared packages: %s to %s',
  (file, specifier) => {
    expect(siteImportViolation(file, specifier, siteDeclares)).toStartWith(`${file} `);
  },
);

it('lets the site use the design system, its own files and its declared packages', () => {
  expect(
    siteImportViolation('apps/site/src/App.tsx', '@visor/ui/marks/MascotMark', siteDeclares),
  ).toBeUndefined();
  expect(siteImportViolation('apps/site/src/App.tsx', './hero/Hero', siteDeclares)).toBeUndefined();
  expect(
    siteImportViolation('apps/site/src/App.tsx', '@visor/brand/wordmark', siteDeclares),
  ).toBeUndefined();
  expect(
    siteImportViolation('apps/site/src/App.tsx', '@visor/design-system/tokens.json', siteDeclares),
  ).toBeUndefined();
  expect(siteImportViolation('apps/site/src/App.tsx', 'react', siteDeclares)).toBeUndefined();
  expect(
    siteImportViolation('apps/site/src/pages/index.astro', 'astro:assets', siteDeclares),
  ).toBeUndefined();
  expect(
    siteImportViolation('apps/site/src/docs/Head.astro', '../theme/ThemePicker', siteDeclares),
  ).toBeUndefined();
});

it.each([
  ['apps/app/src/web/a.tsx', '@visor/testing/render.fixture'],
  ['apps/app/src/server/a.ts', '@visor/testing/browser/chrome'],
  ['apps/browser-extension/src/a.ts', '@visor/testing/browser/browser.fixture'],
  ['apps/site/src/App.tsx', '@visor/testing/browser/browser.fixture'],
  ['packages/ui/src/a.tsx', '@visor/testing/memory-storage.fixture'],
  ['packages/ui/src/a.stories.tsx', '@visor/testing/render.fixture'],
  ['packages/editor/src/a.ts', '../../testing/src/browser.fixture'],
])('keeps the test harness out of what ships: %s to %s', (file, specifier) => {
  expect(harnessViolation(file, specifier)).toBe(
    `${file} imports the test harness outside a test: ${specifier}`,
  );
});

it('lets tests, fixtures, test setup and test tooling use the harness, and the harness use UI', () => {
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
    expect(harnessViolation(file, specifier)).toBeUndefined();
    expect(workspaceImportViolation(file, specifier)).toBeUndefined();
  }
});

it.each([
  ['apps/frame/src/App.tsx', '@visor/ui/marks/MascotMark'],
  ['apps/frame/src/App.tsx', '@visor/editor/code-view/highlights'],
  ['apps/frame/src/data/store.ts', '@visor/testing/render.fixture'],
])(
  'keeps the frame on the contract, the brand and the design system: %s to %s',
  (file, specifier) => {
    expect(frameImportViolation(file, specifier)).toStartWith(`${file} imports `);
  },
);

it('lets the frame use the contract, the brand, the design system and, in tests, the harness', () => {
  for (const [file, specifier] of [
    ['apps/frame/src/data/stream.ts', '@visor/shared/frame/frame'],
    ['apps/frame/src/ui/Mascot.tsx', '@visor/brand/mascot'],
    ['apps/frame/build/tokens.ts', '@visor/design-system/tokens.json'],
    ['apps/frame/src/frame.browser.ts', '@visor/testing/browser/browser.fixture'],
    ['apps/frame/src/testing/frame.fixture.ts', '@visor/testing/browser/browser.fixture'],
    ['apps/frame/src/App.tsx', 'react'],
  ] as const) {
    expect(frameImportViolation(file, specifier)).toBeUndefined();
  }
});
