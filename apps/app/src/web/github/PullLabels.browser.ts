import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

const option = (page: Page, name: string) => page.locator(`[role="option"][data-key="${name}"]`);

// Ordering and rollback beside other picks are in PullLabels.test.tsx; here is what a pick shows on
// the page while gh is still working.
test('shows a label on the page while GitHub works, and takes back a refused one', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('../panels/ChoiceMenus.fixture.tsx', import.meta.url));
  await page.evaluate(() => {
    document.body.dataset.holdLabel = 'true';
  });
  await page.locator('button[aria-label="Edit labels"]').click();

  // Answers the change gh is working on, once it's waiting for `name`.
  const answer = async (name: string, outcome: 'ok' | 'fail') => {
    await expect(page.locator('body')).toHaveAttribute('data-label-held', name);
    await page.evaluate((detail) => {
      document.dispatchEvent(new CustomEvent('answer-label', { detail }));
    }, outcome);
  };

  // The label's chip beside the pull request, outside the picker.
  const chip = (name: string) =>
    page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Labels', exact: true }) })
      .getByText(name, { exact: true });

  const tick = (name: string) => option(page, name).locator('.label-option-check svg');

  await option(page, 'bug').click();
  await expect(option(page, 'bug')).toHaveAttribute('aria-selected', 'true');
  await expect(tick('bug')).toBeVisible();
  await expect(chip('bug')).toBeVisible();
  await expect(page.locator('body')).not.toHaveAttribute('data-mutation');

  await answer('bug', 'ok');
  await expect(page.locator('body')).toHaveAttribute('data-mutation', /bug/);
  await expect(option(page, 'bug')).toHaveAttribute('aria-selected', 'true');

  await option(page, 'docs').click();
  await expect(option(page, 'docs')).toHaveAttribute('aria-selected', 'true');
  await expect(chip('docs')).toBeVisible();

  await answer('docs', 'fail');
  await expect(
    page.getByRole('alertdialog', { name: "Couldn't add the docs label" }),
  ).toContainText('Label update failed.');
  await expect(option(page, 'docs')).toHaveAttribute('aria-selected', 'false');
  await expect(tick('docs')).toHaveCount(0);
  await expect(chip('docs')).toHaveCount(0);
  await expect(option(page, 'bug')).toHaveAttribute('aria-selected', 'true');
  await expect(chip('bug')).toBeVisible();
});
