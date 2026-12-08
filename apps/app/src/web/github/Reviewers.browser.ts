import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';

const option = (page: Page, login: string) => page.locator(`[role="option"][data-key="${login}"]`);

// oxlint-disable-next-line visor/comments -- happy-dom has no layout
// Picking, rollback and dismissing are in Reviewers.test.tsx; here is how a row lines up.
test("lines up a reviewer option's login and suggestion beside its avatar", async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('../panels/ChoiceMenus.fixture.tsx', import.meta.url));
  await page.locator('button[aria-label="Request a reviewer"]').click();

  const search = page.locator('.picker-search input');

  await search.focus();
  await search.selectText();
  await page.keyboard.insertText('reviewer-0');
  await expect(option(page, 'reviewer-0')).toBeAttached();
  expect(
    await option(page, 'reviewer-0').evaluate((row) => {
      const avatar = row.firstElementChild?.getBoundingClientRect();
      const label = row.querySelector('[slot=label]')?.getBoundingClientRect();
      const description = row.querySelector('[slot=description]')?.getBoundingClientRect();

      return Boolean(
        avatar &&
        label &&
        description &&
        label.left >= avatar.right + 7 &&
        Math.abs(label.left - description.left) < 1,
      );
    }),
  ).toBe(true);
});
