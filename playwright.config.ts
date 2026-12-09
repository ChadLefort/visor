import { resolve } from 'node:path';

import { defineConfig } from '@playwright/test';

import { prepareBuildsDirectory } from './packages/testing/src/browser/browser-builds.fixture';
import { sharedConfig } from './tooling/test-lanes/playwright-shared';

const shared = sharedConfig('browser');

// oxlint-disable-next-line visor/comments -- sharedConfig drops the owner's VISOR_* variables
// After sharedConfig, which clears the owner's environment, so the workers inherit this directory.
prepareBuildsDirectory();

// oxlint-disable-next-line visor/comments
// Playwright matches ignores against absolute paths, so this one names the checkout's own directory
// rather than any `.claude` above it.
const agentFiles = new RegExp(`^${RegExp.escape(resolve('.claude'))}/`);

const ignored = ['**/node_modules/**', agentFiles, '.cache/**', '**/dist/**'];

export default defineConfig({
  ...shared,
  // oxlint-disable-next-line visor/comments
  // Tests are found from this directory, Playwright's default testDir. Naming it makes Fallow count
  // every file under it as a test, which hides unused files and exports.
  testMatch: '**/*.browser.ts',
  testIgnore: ignored,
  // oxlint-disable-next-line visor/comments -- Playwright runs a project's dependencies only when it has tests
  // A run builds only what its projects need. Builds run as tests, with no time limit.
  projects: [
    {
      name: 'fixture pages setup',
      testMatch: 'packages/testing/src/browser/browser-setup.fixture.ts',
      timeout: 0,
    },
    { name: 'site setup', testMatch: 'apps/site/src/browser-setup.fixture.ts', timeout: 0 },
    { name: 'frame setup', testMatch: 'apps/frame/browser-setup.fixture.ts', timeout: 0 },
    { name: 'site', testMatch: 'apps/site/**/*.browser.ts', dependencies: ['site setup'] },
    { name: 'frame', testMatch: 'apps/frame/**/*.browser.ts', dependencies: ['frame setup'] },
    {
      name: 'browser',
      // oxlint-disable-next-line visor/comments -- Playwright takes a project's testIgnore in place of the config's
      // A project's ignores replace the config's rather than adding to them.
      testIgnore: [...ignored, 'apps/site/**', 'apps/frame/**'],
      dependencies: ['fixture pages setup'],
    },
  ],
  // Each test has a page and a fake backend of its own, so a file's tests spread over workers: four
  // locally and one on CI (docs/internal/testing.md says why).
  fullyParallel: true,
  workers: process.env.CI ? 1 : 4,
  timeout: 30_000,
  expect: { timeout: 15_000 },
  retries: 0,
  use: {
    ...shared.use,
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'no-preference',
    actionTimeout: 10_000,
    launchOptions: {
      ...shared.use.launchOptions,
      // Fixtures only: no host but loopback resolves, so nothing reaches the network.
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
    },
  },
});
