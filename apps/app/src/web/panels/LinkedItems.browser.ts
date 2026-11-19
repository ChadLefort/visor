import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

// Ordering and refusals beside other links are in LinkedItems.test.tsx; here is what linking and
// unlinking show on the page while the backend is still saving.
const linkedWork = (page: Page) =>
  page
    .getByRole('region', { name: 'Linked work' })
    .filter({ has: page.getByText('Conversation 0') });

// Answers the link the backend is saving, once it's waiting for `name`.
const answer = async (page: Page, name: string, outcome: 'ok' | 'fail') => {
  await expect(page.locator('body')).toHaveAttribute('data-link-held', name);
  await page.evaluate((detail) => {
    document.dispatchEvent(new CustomEvent('answer-link', { detail }));
  }, outcome);
};

test('a chat shows as linked at once, and a removal the backend refuses comes back with a toast', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./ChoiceMenus.fixture.tsx', import.meta.url));
  await page.evaluate(() => {
    document.body.dataset.holdLink = 'true';
  });

  // The issue's panel, which already lists the chat linked to it.
  const panel = linkedWork(page);

  await panel.getByRole('button', { name: 'Link a chat' }).click();
  await expect(page.locator('input:focus')).toBeAttached();
  await page.keyboard.insertText('Conversation 7');
  await page.getByRole('menuitemcheckbox').filter({ hasText: 'Conversation 7' }).first().click();
  await expect(panel.getByRole('button', { name: 'Remove link to Conversation 7' })).toBeVisible();
  // The picker stays open to link more: with its search empty, Esc closes it.
  await page.getByRole('searchbox').fill('');
  await page.keyboard.press('Escape');
  await expect(page.locator('.link-picker-popover')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Link a chat' })).toBeEnabled();

  await answer(page, 'link Conversation 7', 'ok');
  await expect(page.locator('body')).toHaveAttribute('data-mutation', /DEMO-1/);
  await expect(panel.getByRole('button', { name: 'Remove link to Conversation 7' })).toBeVisible();

  await panel.getByRole('button', { name: 'Remove link to Conversation 7' }).click();
  await expect(panel.getByRole('button', { name: 'Remove link to Conversation 7' })).toHaveCount(0);

  await answer(page, 'unlink Conversation 7', 'fail');
  await expect(
    page.getByRole('alert').filter({ hasText: "Couldn't remove the link to Conversation 7" }),
  ).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Remove link to Conversation 7' })).toBeVisible();
});
