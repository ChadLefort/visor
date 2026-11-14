import type { Page } from '@playwright/test';
import {
  expect,
  fakeBackend,
  openAsKeyboardCloses,
  sheetAtRest,
  sheetSettled,
  test,
} from '@visor/testing/browser.fixture';

const trigger = (page: Page) => page.getByRole('button', { name: 'Open options' });

const openSheet = async (page: Page) => {
  await page.keyboard.press('Enter');
  await sheetSettled(page);
};

const dismissed = async (page: Page) => {
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
  await expect(trigger(page)).toBeFocused();
};

const checkScrollingAndTabOrder = async (page: Page) => {
  // The dialog takes focus once it has settled, which can be a while after it shows.
  await expect(page.locator('[role=dialog]:focus-within')).toBeAttached();
  expect(
    await page.locator('.bottom-sheet-content').evaluate((content) => {
      const sheet = document.querySelector('.bottom-sheet')?.getBoundingClientRect();

      return (
        !!sheet &&
        content.scrollHeight > content.clientHeight &&
        sheet.height <= innerHeight * 0.85 + 1 &&
        Math.abs(sheet.bottom - innerHeight) < 2 &&
        sheet.left >= 0 &&
        sheet.right <= innerWidth &&
        document.documentElement.scrollWidth <= innerWidth
      );
    }),
  ).toBe(true);
  await page.getByRole('button', { name: 'Close options' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Search options' })).toBeFocused();
};

test('keeps standalone sheets scrollable on small screens and restores keyboard focus after dismissal', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./BottomSheet.fixture.tsx', import.meta.url));
  await expect(trigger(page)).toBeVisible();

  for (const width of [390, 320]) {
    await page.emulateMedia({ reducedMotion: width === 390 ? 'reduce' : 'no-preference' });
    await page.setViewportSize({ width, height: 740 });
    await trigger(page).focus();
    await openSheet(page);
    await checkScrollingAndTabOrder(page);
    await page.keyboard.press('Escape');
    await dismissed(page);
    await openSheet(page);
    await page.getByRole('button', { name: 'Close options' }).click();
    await dismissed(page);
  }
});

test('opens all the way up when the keyboard goes as it slides in and its content comes late', async ({
  page,
  openFixture,
}) => {
  const held: (() => void)[] = [];

  await fakeBackend(page, async () => {
    await new Promise<void>((resolve) => held.push(resolve));

    return Response.json(Array.from({ length: 40 }, (_, index) => `Late option ${index + 1}`));
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(new URL('./BottomSheet.fixture.tsx', import.meta.url));

  const late = page.getByRole('button', { name: 'Open late options' });

  await expect(late).toBeVisible();

  // Twice, so a size kept from the first opening can't pass the second.
  for (const opening of ['first', 'second']) {
    await openAsKeyboardCloses(page, () => late.click());
    await expect(page.getByText('Loading options'), opening).toBeVisible();
    await sheetAtRest(page);
    await expect.poll(() => held.length).toBe(1);
    held.shift()?.();
    await expect(page.getByText('Late option 40', { exact: true })).toBeAttached();
    await sheetAtRest(page);
    await page.getByRole('button', { name: 'Close late options' }).click();
    await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
  }
});
