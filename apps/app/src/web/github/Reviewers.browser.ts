import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

const option = (page: Page, login: string) => page.locator(`[role="option"][data-key="${login}"]`);

// Ordering, rollback and dismissing are in Reviewers.test.tsx; here are how a row lines up and what
// a pick shows on the page while gh is still working.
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

test('shows a pick on the page while GitHub works, and takes back a refused one', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('../panels/ChoiceMenus.fixture.tsx', import.meta.url));
  await page.evaluate(() => {
    document.body.dataset.holdReviewer = 'true';
  });
  await page.locator('button[aria-label="Request a reviewer"]').click();

  // Answers the change gh is working on, once it's waiting for `login`.
  const answer = async (login: string, outcome: 'ok' | 'fail') => {
    await expect(page.locator('body')).toHaveAttribute('data-reviewer-held', login);
    await page.evaluate((detail) => {
      document.dispatchEvent(new CustomEvent('answer-reviewer', { detail }));
    }, outcome);
  };

  const asked = (login: string) => page.getByRole('button', { name: `Remove ${login}` });
  const tick = (login: string) => option(page, login).locator('.reviewer-option-check svg');

  await option(page, 'reviewer-0').click();
  await expect(option(page, 'reviewer-0')).toHaveAttribute('aria-selected', 'true');
  await expect(tick('reviewer-0')).toBeVisible();
  await expect(asked('reviewer-0')).toBeVisible();
  await expect(page.locator('body')).not.toHaveAttribute('data-mutation');

  await answer('reviewer-0', 'ok');
  await expect(page.locator('body')).toHaveAttribute('data-mutation', /reviewer-0/);
  await expect(option(page, 'reviewer-0')).toHaveAttribute('aria-selected', 'true');

  await option(page, 'reviewer-1').click();
  await expect(option(page, 'reviewer-1')).toHaveAttribute('aria-selected', 'true');
  await expect(asked('reviewer-1')).toBeVisible();

  await answer('reviewer-1', 'fail');
  await expect(
    page.getByRole('alertdialog', { name: "Couldn't ask reviewer-1 to review" }),
  ).toContainText('Reviewer update failed.');
  await expect(option(page, 'reviewer-1')).toHaveAttribute('aria-selected', 'false');
  await expect(tick('reviewer-1')).toHaveCount(0);
  await expect(asked('reviewer-1')).toHaveCount(0);
  await expect(option(page, 'reviewer-0')).toHaveAttribute('aria-selected', 'true');
  await expect(asked('reviewer-0')).toBeVisible();
});
