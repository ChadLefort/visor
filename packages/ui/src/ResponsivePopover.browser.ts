import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

test.use({ reducedMotion: 'reduce', hasTouch: true });

const editTrigger = (page: Page) => page.getByRole('button', { name: 'Edit options' });
const versionTrigger = (page: Page) => page.getByRole('button', { name: 'Choose version' });

/**
 * Waits for the sheet to rest against the bottom of the screen. Short of full intersection, its
 * overlay never reports itself expanded for `sheetSettled`, and after a resize its contents stop
 * being inert a moment before it stops scrolling in, so a press any sooner lands on a moving sheet.
 */
const sheetAtRest = (page: Page) =>
  expect
    .poll(() =>
      page
        .locator('.bottom-sheet')
        .evaluate((sheet) => Math.abs(sheet.getBoundingClientRect().bottom - innerHeight) < 2),
    )
    .toBe(true);

const checkDialogClose = async (page: Page, width: number) => {
  await editTrigger(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('textbox')).toBeVisible();
  await expect(page.locator('[role=dialog]:focus-within')).toBeAttached();

  // A sheet's contents can't be used until it has finished entering.
  await expect(page.locator('.bottom-sheet-content [inert]')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.locator('.bottom-sheet')).toHaveCount(width < 768 ? 1 : 0);

  if (width < 768) await sheetAtRest(page);

  await page.getByRole('button', { name: 'Save options' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(editTrigger(page)).toBeFocused();
};

// Safari can leave the resting sheet a fraction short of full intersection.
const simulatePartialIntersection = (page: Page) =>
  page.evaluate(() => {
    const Observer = window.IntersectionObserver;

    window.IntersectionObserver = class extends Observer {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        super(
          (entries, observer) =>
            callback(
              entries.map((entry) =>
                entry.target.hasAttribute('data-sheet-content') && entry.intersectionRatio === 1
                  ? new Proxy(entry, {
                      get: (target, key) =>
                        key === 'intersectionRatio' ? 0.999 : Reflect.get(target, key, target),
                    })
                  : entry,
              ),
              observer,
            ),
          options,
        );
      }
    };
  });

const selectVersion = async (page: Page, width: number) => {
  if (width >= 768) {
    await page.getByRole('menuitemradio').first().focus();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');

    return;
  }

  await expect(page.locator('.bottom-sheet-overlay[data-entering]')).toHaveCount(0);
  await expect(page.locator('.bottom-sheet-content [inert]')).toHaveCount(0);
  await sheetAtRest(page);
  await page.getByRole('menuitemradio').nth(1).tap();
};

test('adapts dialog and menu trigger state without nested dialogs or losing close behavior', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./ResponsivePopover.fixture.tsx', import.meta.url));
  await expect(page.locator('output')).toBeAttached();

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 740 });

    if (width < 768) await simulatePartialIntersection(page);

    await checkDialogClose(page, width);
    await versionTrigger(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitemradio')).toHaveCount(2);
    await selectVersion(page, width);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.locator('output')).toHaveText('two');

    // React Aria restores focus a frame after closing, which would land in the next step.
    if (width >= 768) await expect(versionTrigger(page)).toBeFocused();
  }
});
