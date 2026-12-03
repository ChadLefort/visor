import { resolve } from 'node:path';

import { defineConfig } from '@playwright/test';

import { sharedConfig } from './tooling/test-lanes/playwright-shared';

const shared = sharedConfig('browser');

// oxlint-disable-next-line visor/comments
// Playwright matches ignores against absolute paths, so this one names the checkout's own directory
// rather than any `.claude` above it.
const agentFiles = new RegExp(`^${RegExp.escape(resolve('.claude'))}/`);

export default defineConfig({
  ...shared,
  // oxlint-disable-next-line visor/comments
  // Tests are found from this directory, Playwright's default testDir. Naming it makes Fallow count
  // every file under it as a test, which hides unused files and exports.
  testMatch: '**/*.browser.ts',
  testIgnore: ['**/node_modules/**', agentFiles, '.cache/**', '**/dist/**'],
  globalSetup: [
    './packages/testing/src/browser/browser-setup.fixture.ts',
    './apps/site/src/browser-setup.ts',
    './apps/frame/browser-setup.ts',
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
