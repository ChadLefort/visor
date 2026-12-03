import { expect, sheetSettled, test } from '@visor/testing/browser/browser.fixture';

test.use({ viewport: { width: 390, height: 740 } });

test('defers standalone menu autofocus until the native sheet entrance finishes', async ({
  page,
  openFixture,
}) => {
  const trigger = page.getByRole('button', { name: 'Open actions' });

  await openFixture(new URL('./BottomSheet.fixture.tsx', import.meta.url));
  await expect(page.locator('output')).toBeAttached();
  await trigger.focus();
  await page.keyboard.press('Enter');
  await sheetSettled(page);
  await expect(page.locator('[role=menu]:focus-within')).toBeAttached();
  expect(
    await page
      .locator('.bottom-sheet')
      .evaluate((sheet) => sheet.getBoundingClientRect().bottom <= innerHeight + 1),
  ).toBe(true);
  await page.keyboard.press('End');
  await expect(page.locator('[data-key=last]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
  await expect(page.locator('output')).toHaveText('last');
  await expect(trigger).toBeFocused();
});
