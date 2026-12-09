import { resolve } from 'node:path';

import { defineConfig } from '@playwright/test';

import { VISUAL } from './apps/app/e2e/visual/capture.fixture';
import { DEMO_NOW } from './packages/testing/src/demo/demo-clock';
import { DEMO_IDLE, demoBannerPattern } from './packages/testing/src/demo/demo-output';
import { sharedConfig } from './tooling/test-lanes/playwright-shared';

const shared = sharedConfig('e2e');

// Git-ignored, apart from the bench's build so the two never write over each other.
const build = resolve('apps/app/e2e/.build');

export default defineConfig({
  ...shared,
  testDir: 'apps/app/e2e',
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
      use: { actionTimeout: 10_000 },
    },
    { name: 'visual', testMatch: '**/*.visual.ts' },
  ],
  webServer: [
    {
      name: 'demo',
      command: [
        `bun --bun vite build --configLoader native --outDir ${build} --logLevel warn`,
        `env -u NODE_ENV bun --no-env-file --preload ../../packages/testing/src/isolation/isolation-preload.ts --preload ./src/build/bench/production-preload.ts src/dev-demo.ts --no-open --no-chrome --clock ${DEMO_NOW} --port 0`,
      ].join(' && '),
      wait: {
        stdout: new RegExp(
          `${demoBannerPattern('visor_e2e_origin').source}[\\s\\S]*^${RegExp.escape(DEMO_IDLE)}$`,
          'm',
        ),
      },
      env: { TZ: 'UTC', DEMO_PRODUCTION_BUILD: build },
      timeout: 180_000,
      cwd: 'apps/app',
      reuseExistingServer: false,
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
            gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 5000 },
          },
        ]
      : []),
  ],
});
