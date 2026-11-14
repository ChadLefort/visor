import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';
import * as z from 'zod';

import { fontsLoaded, freezeClock, OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';

// Where the config's Storybook server said it serves.
const STORYBOOK = process.env.VISOR_E2E_STORYBOOK;

// One Dark, the default, and the light theme the Storybook a11y check runs.
const THEMES = ['one-dark', 'github-light'];

const IndexSchema = z.object({
  entries: z.record(z.string(), z.object({ id: z.string(), type: z.string() })),
});

/** Every story in the built Storybook, read only where the suite runs. */
const stories = VISUAL
  ? Object.values(
      IndexSchema.parse(
        JSON.parse(
          readFileSync(new URL('../../storybook-static/index.json', import.meta.url), 'utf8'),
        ),
      ).entries,
    )
      .filter(({ type }) => type === 'story')
      .map(({ id }) => id)
  : [];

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

for (const theme of THEMES)
  for (const id of stories)
    test(`${id} in ${theme}`, async ({ page }) => {
      await freezeClock(page);

      if (id.startsWith('overlays-toasts--')) await holdToasts(page);

      await page.goto(
        `${STORYBOOK}/iframe.html?${new URLSearchParams({ id, viewMode: 'story', globals: `theme:${theme}` })}`,
      );
      // Storybook says so once the story has rendered and its play function has finished.
      await page.waitForFunction(
        `window.__STORYBOOK_ADDONS_CHANNEL__?.last('storyFinished')?.[0]?.storyId === ${JSON.stringify(id)}`,
      );
      await fontsLoaded(page);

      await expect(page).toHaveScreenshot(`${theme}/${id}.png`);
    });
