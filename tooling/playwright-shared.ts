import { resolve } from 'node:path';

import type { PlaywrightTestConfig } from '@playwright/test';
import { chromeExecutable } from '@visor/testing/chrome';
import { isolatePlaywright } from '@visor/testing/isolation';

const ROOT = resolve(import.meta.dirname, '..');

/**
 * What the browser and end-to-end configs share, each writing its results and report to a folder
 * named for it. Loading it gives the runner, its workers, Chrome and any web server a test home,
 * config and refusing tools, and the guard that fails a test touching the real ones.
 */
export const sharedConfig = (name: 'browser' | 'e2e') => {
  isolatePlaywright();

  return {
    outputDir: resolve(ROOT, 'test-results', name),
    forbidOnly: Boolean(process.env.CI),
    reporter: [
      ['list'],
      ['html', { open: 'never', outputFolder: resolve(ROOT, 'playwright-report', name) }],
    ],
    use: {
      deviceScaleFactor: 1,
      locale: 'en-US',
      timezoneId: 'UTC',
      trace: 'retain-on-failure',
      screenshot: 'only-on-failure',
      // Chrome on a Mac; the Linux container brings Playwright's own Chromium.
      launchOptions: { executablePath: chromeExecutable() },
    },
  } satisfies PlaywrightTestConfig;
};
