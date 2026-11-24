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
  await expect(chell.locator('img')).toHaveAttribute('data-loaded', '');

  // Doug's is a 404, so the image goes and his initials stay.
  const doug = panel(page).getByRole('row', { name: /TEST-426: Dim the lights/ });

  await expect(doug.locator('img')).toHaveCount(0);
  await expect(doug.locator('.avatar-initials')).toHaveText('DR');

  // Cave has no picture to try.
  const cave = panel(page).getByRole('row', { name: /Release 2\.4\.0/ });

  await expect(cave.locator('img')).toHaveCount(0);
  await expect(cave.locator('.avatar-initials')).toHaveText('CJ');
});
