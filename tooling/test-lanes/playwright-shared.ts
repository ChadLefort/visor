import { resolve } from 'node:path';

import type { PlaywrightTestConfig } from '@playwright/test';
import { chromeExecutable } from '@visor/testing/browser/chrome';
import { isolatePlaywright } from '@visor/testing/isolation/isolation';

import { ROOT } from '../repo';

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
      // oxlint-disable-next-line visor/comments -- Playwright emulates light unless told
      // Dark, so Auto, the default theme, draws One Dark.
      colorScheme: 'dark',
      trace: 'retain-on-failure',
      screenshot: 'only-on-failure',
      // Chrome on a Mac; the Linux container brings Playwright's own Chromium.
      launchOptions: { executablePath: chromeExecutable() },
    },
  } satisfies PlaywrightTestConfig;
};
