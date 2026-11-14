import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { pullHistoryBackend } from './pull-history-data.fixture';

const STATE_TRIGGER = 'button[aria-label^="Pull request state"]';

const rows = (page: Page, titles: string[]) =>
  expect(page.locator('.page-row-title')).toHaveText(titles);

const openStates = async (page: Page) => {
  await page.locator(STATE_TRIGGER).focus();
  await page.keyboard.press('Enter');
  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean(
          document
            .querySelector('[role="menuitemcheckbox"][data-key="closed"]')
            ?.closest('.filter-popover, .bottom-sheet')
            ?.contains(document.activeElement),
        ),
      ),
    )
    .toBe(true);
};

// Toggles a state from the keyboard; the menu stays open for more.
const chooseState = async (page: Page, state: string) => {
  await page.locator(`[role="menuitemcheckbox"][data-key="${state}"]`).focus();
  await page.keyboard.press(' ');
};

const closeStates = async (page: Page) => {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
};

// Every state in the sheet or popover is on screen, none cut off at an edge.
const statesFit = async (page: Page) =>
  expect(
    await page.locator('[role="menuitemcheckbox"]').evaluateAll((items) =>
      items.every((item) => {
        const bounds = item.getBoundingClientRect();

        return bounds.width > 0 && bounds.left >= 0 && bounds.right <= innerWidth;
      }),
    ),
  ).toBe(true);

const icons = (page: Page) =>
  page
    .locator('.pull-state-icon')
    .evaluateAll((elements) =>
      elements.map((icon) => [icon.getAttribute('aria-label'), getComputedStyle(icon).color]),
    );

// Reading, combining and clearing states, links and failures are in PullHistory.test.tsx; this is the
// phone's bottom sheet and the desktop popover, whether their states fit, and the icons' colors.
for (const width of [390, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, isMobile: width < 760 });

    test(`the PR states fit their sheet or popover, and history icons differ, at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      const backend = pullHistoryBackend();

      await fakeBackend(page, backend.handleRequest);
      await openFixture(new URL('./PullHistory.fixture.tsx', import.meta.url));
      await rows(page, ['open change 1', 'open change 2', 'open change 3']);
      await openStates(page);
      await statesFit(page);
      await chooseState(page, 'merged');
      await chooseState(page, 'closed');
      await closeStates(page);
      await rows(page, ['merged change 4', 'merged change 5', 'closed change 6']);

      // The icons tell merged from closed by more than their label.
      const [[merged, mergedColor] = [], , [closed, closedColor] = []] = await icons(page);

      expect([merged, closed]).toEqual(['Merged', 'Closed']);
      expect(closedColor).not.toBe(mergedColor);
    });
  });
}
