import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { storyIds } from '@visor/app/src/build/storybook-static';

import { fontsLoaded, freezeClock, OUTSIDE_CONTAINER, THEMES, VISUAL } from './capture.fixture';

const STORYBOOK = process.env.VISOR_E2E_STORYBOOK;

const stories = VISUAL ? storyIds() : [];

/**
 * Toasts close on a countdown of real time, which the frozen clock doesn't stop, so a capture could
 * race it. Their queue holds every countdown while the page is hidden, so a toast story's page says
 * it is, and its toasts stay as they rose.
 */
const holdToasts = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
  });

test.use({ viewport: { width: 800, height: 600 } });

test('stories are captured in the Linux container', () => {
  test.skip(!VISUAL, OUTSIDE_CONTAINER);
  expect(stories.length).toBeGreaterThan(0);
});

for (const theme of THEMES) {
  for (const id of stories) {
    test(`${id} in ${theme}`, async ({ page }) => {
      await freezeClock(page);

      if (id.startsWith('overlays-toasts--')) await holdToasts(page);

      await page.goto(
        `${STORYBOOK}/iframe.html?${new URLSearchParams({ id, viewMode: 'story', globals: `theme:${theme}` })}`,
      );
      await page.waitForFunction(
        `window.__STORYBOOK_ADDONS_CHANNEL__?.last('storyFinished')?.[0]?.storyId === ${JSON.stringify(id)}`,
      );
      await fontsLoaded(page);

      await expect(page).toHaveScreenshot(`${theme}/${id}.png`);
    });
  }
}
