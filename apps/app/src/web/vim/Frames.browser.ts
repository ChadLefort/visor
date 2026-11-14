import type { Page } from '@playwright/test';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

const open = async (page: Page, openFixture: OpenFixture) => {
  await openFixture(new URL('./Frames.fixture.tsx', import.meta.url), { styles: false });
  await expect(button(page, 'Notifications')).toBeVisible();
};

test('a frame entered with nothing of its own lands in the nearest pane it holds, level or not', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await button(page, 'Notifications').focus();
  await page.keyboard.press('Control+j');
  await expect(button(page, 'Capture')).toBeFocused();
  // Back up to where the move started.
  await page.keyboard.press('Control+k');
  await expect(button(page, 'Notifications')).toBeFocused();
});

test('moves that landed before land where they did, and an edge is still an edge', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await button(page, 'Overview').focus();
  await page.keyboard.press('Control+j');
  await expect(button(page, 'Capture')).toBeFocused();
  await page.keyboard.press('Control+j');
  await expect(button(page, 'Row')).toBeFocused();
  await page.keyboard.press('Control+h');
  await expect(page.getByRole('link', { name: 'Board' })).toBeFocused();
  await page.keyboard.press('Control+l');
  await expect(button(page, 'Row')).toBeFocused();
  // Right of the list is only main-content, which holds it.
  await page.keyboard.press('Control+l');
  await expect(button(page, 'Row')).toBeFocused();
});

test('a pane the frame holds level with focus wins, however far, over a nearer one', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./Frames.fixture.tsx', import.meta.url), {
    styles: false,
    search: '?details',
  });
  await button(page, 'Notifications').focus();
  await page.keyboard.press('Control+j');
  await expect(button(page, 'Detail')).toBeFocused();
});
