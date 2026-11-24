import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { gitBackend } from './git-backend.fixture';

const open = async (
  page: Page,
  openFixture: (url: URL, options?: { search?: string }) => Promise<void>,
) => {
  await fakeBackend(page, gitBackend().handle);
  await openFixture(new URL('./GitPanel.fixture.tsx', import.meta.url), { search: '?panel=chat' });
};

const panel = (page: Page) => page.getByRole('complementary', { name: 'Git' });

test.use({ viewport: { width: 1280, height: 860 } });

test("History shows each author's picture, and keeps their monogram when there is none or it fails", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await panel(page).getByRole('tab', { name: 'History' }).click();

  // Chell's picture loads over her monogram.
  const chell = panel(page).getByRole('row', { name: /TEST-431: Greet test subjects by name/ });

  await expect(chell.locator('img')).toHaveAttribute('src', '/api/git/avatar/u5001');
  await expect(chell.locator('img')).toHaveAttribute('data-loaded', 'true');

  // Doug's is a 404, so the image goes and his initials stay.
  const doug = panel(page).getByRole('row', { name: /TEST-426: Dim the lights/ });

  await expect(doug.locator('img')).toHaveCount(0);
  await expect(doug.locator('.avatar-initials')).toHaveText('DR');

  // Cave has no picture to try.
  const cave = panel(page).getByRole('row', { name: /Release 2\.4\.0/ });

  await expect(cave.locator('img')).toHaveCount(0);
  await expect(cave.locator('.avatar-initials')).toHaveText('CJ');
});

test('Against a commit lists each commit with its author, its age and its id, and marks HEAD', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await panel(page)
    .getByRole('button', { name: /Working tree/ })
    .click();
  await page.getByRole('option', { name: 'Against a commit…' }).click();

  const picker = page.getByRole('dialog', { name: 'Compare against a commit' });
  const head = picker.getByRole('option', { name: /Greet test subjects by name/ });

  await expect(head.locator('img')).toHaveAttribute('src', '/api/git/avatar/u5001');
  await expect(head).toContainText('Chell Johnson');
  await expect(head).toContainText('81458c8');
  await expect(head).toContainText('HEAD');
  await expect(picker.getByRole('option', { name: /Cache saved carts/ })).not.toContainText('HEAD');
});
