import { resolve } from 'node:path';

import { defineConfig } from '@playwright/test';

import { VISUAL } from './apps/app/e2e/visual/capture.fixture';
import { DEMO_NOW } from './apps/app/src/demo/clock';
import { sharedConfig } from './tooling/playwright-shared';

// End-to-end and visual tests: the whole app on the demo, which this config starts for the run.
const shared = sharedConfig('e2e');

// Git-ignored, apart from the bench's build so the two never write over each other.
const build = resolve('apps/app/e2e/.build');

export default defineConfig({
  ...shared,
  testDir: 'apps/app/e2e',
  // One demo serves every test.
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', scale: 'css' },
  },
  // Baselines come only from the Linux container, so the path carries no platform.
  snapshotPathTemplate: '{testDir}/{testFileDir}/__screenshots__/{testFileName}/{arg}{ext}',
  use: {
    ...shared.use,
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  },
  projects: [
    {
      name: 'e2e',
      testMatch: '**/*.e2e.ts',
      // A click that can't land fails as that, long before the test's own timeout.
      use: { actionTimeout: 10_000 },
    },
    { name: 'visual', testMatch: '**/*.visual.ts' },
  ],
  webServer: [
    {
      name: 'demo',
      // The demo makes a throwaway HOME, profile and Git repository under the temp folder, strips
      // tokens from its environment, and runs a scripted model with fixture Jira, GitHub and
      // Google. Like the bench, it serves this checkout's production build rather than Vite's dev
      // server, with the React build the app ships with. It binds a port the system picks and
      // starts no Chrome for its browser tools, which no test drives.
      command: [
        `bun --bun vite build --configLoader native --outDir ${build} --logLevel warn`,
        `env -u NODE_ENV bun --no-env-file --preload ../../packages/testing/src/isolation-preload.ts --preload ./src/build/bench/production-preload.ts src/dev-demo.ts --no-open --no-chrome --clock ${DEMO_NOW} --port 0`,
      ].join(' && '),
      // Its origin, for the tests, and then its line once the seeded tickets and chats have
      // finished their scripted work, so no test sees them move.
      wait: { stdout: /^Visor demo: (?<visor_e2e_origin>http:\S+)$[\s\S]*^Visor demo is idle\.$/m },
      env: { TZ: 'UTC', DEMO_PRODUCTION_BUILD: build },
      timeout: 180_000,
      cwd: 'apps/app',
      reuseExistingServer: false,
      // Ctrl-C's signal lets the demo delete its data; on SIGTERM it exits without.
      gracefulShutdown: { signal: 'SIGINT', timeout: 15_000 },
    },
    ...(VISUAL
      ? [
          {
            name: 'storybook',
            command: 'bun e2e/visual/storybook-server.ts',
            cwd: 'apps/app',
            wait: { stdout: /^Storybook: (?<visor_e2e_storybook>http:\S+?)\/?$/m },
            reuseExistingServer: false,
            gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 5_000 },
          },
        ]
      : []),
  ],
});
