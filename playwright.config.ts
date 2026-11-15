import { resolve } from 'node:path';

import { defineConfig } from '@playwright/test';

import { sharedConfig } from './tooling/playwright-shared';

// Browser tests: one component or page on a fixture backend, `*.browser.ts` beside its source. The
// end-to-end and visual tests have a config of their own, `playwright.e2e.config.ts`.
const shared = sharedConfig('browser');

// Playwright matches ignores against absolute paths, so this one names the checkout's own folder
// rather than any `.claude` above it.
const agentFiles = new RegExp(`^${RegExp.escape(resolve('.claude'))}/`);

export default defineConfig({
  ...shared,
  // Tests are found from this folder, Playwright's default testDir. Naming it makes Fallow count
  // every file under it as a test, which hides unused files and exports.
  testMatch: '**/*.browser.ts',
  testIgnore: ['**/node_modules/**', agentFiles, '.cache/**', '**/dist/**'],
  // The fixture pages and the site, built once a run for every worker before any test runs.
  globalSetup: [
    './packages/testing/src/browser-setup.fixture.ts',
    './apps/site/src/browser-setup.ts',
    './apps/frame/browser-setup.ts',
  ],
  // Each test has a page and a fake backend of its own, so a file's tests spread over workers: four
  // locally and one on CI (docs/internal/testing.md says why).
  fullyParallel: true,
  workers: process.env.CI ? 1 : 4,
  timeout: 30_000,
  expect: { timeout: 15_000 },
  // A flaky browser test fails rather than passing on a second try.
  retries: 0,
  use: {
    ...shared.use,
    viewport: { width: 1280, height: 900 },
    // As a person's browser has it; a test that wants reduced motion asks for it.
    reducedMotion: 'no-preference',
    // A click that can't land fails as that, long before the test's own timeout.
    actionTimeout: 10_000,
    launchOptions: {
      ...shared.use.launchOptions,
      // Fixtures only: no host but loopback resolves, so nothing reaches the network.
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
    },
  },
});
