import type { Page } from '@playwright/test';
import {
  expect,
  fakeBackend,
  openAsKeyboardCloses,
  sheetAtRest,
  sheetSettled,
  test,
} from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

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

test.describe('a standalone menu', () => {
  test.use({ viewport: { width: 390, height: 740 } });

  test('defers its autofocus until the native sheet entrance finishes', async ({
    page,
    openFixture,
  }) => {
    const actions = page.getByRole('button', { name: 'Open actions' });

    await openFixture(new URL('./BottomSheet.fixture.tsx', import.meta.url));
    await expect(page.locator('output')).toBeAttached();
    await actions.focus();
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
    await expect(actions).toBeFocused();
  });
});

test('swipes away once it has entered', async ({ page, openFixture }) => {
  await openFixture(new URL('./BottomSheet.fixture.tsx', import.meta.url));
  await page.setViewportSize({ width: 390, height: 740 });
  await trigger(page).focus();
  await openSheet(page);

  await page.locator('.bottom-sheet-heading').hover({ position: { x: 8, y: 8 } });
  await page.mouse.wheel(0, -1200);
  await dismissed(page);
});

test('opens all the way up when the keyboard goes as it slides in and its content comes late', async ({
  page,
  openFixture,
}) => {
  const held: (() => void)[] = [];

  await fakeBackend(page, async () => {
    await new Promise<void>((resolve) => {
      held.push(resolve);
    });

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

// How much of the page's foot iOS Safari's floating toolbar covers, as the visible viewport ends
// above it, and the inset a phone's home indicator takes.
const TOOLBAR = 90;
const HOME_INDICATOR = 34;

const sheetFoot = (page: Page) =>
  page.locator('.bottom-sheet').evaluate((sheet) => {
    const style = getComputedStyle(sheet);
    const content = sheet.querySelector('.bottom-sheet-content');

    if (!content) return undefined;

    content.scrollTop = content.scrollHeight;

    const last = [...content.querySelectorAll('button')].at(-1)?.getBoundingClientRect();

    return {
      covered: Math.round(innerHeight - sheet.getBoundingClientRect().bottom),
      lastShown: !!last && last.bottom <= sheet.getBoundingClientRect().bottom,
      corner: style.borderBottomLeftRadius,
      border: style.borderBottomWidth,
      padding: getComputedStyle(content).paddingBottom,
    };
  });

// `safeBottom` stands in for the home indicator's inset, which a desktop browser never has.
const openOptions = async (page: Page, openFixture: OpenFixture, safeBottom?: number) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(new URL('./BottomSheet.fixture.tsx', import.meta.url));

  if (safeBottom !== undefined) {
    await page.evaluate((inset) => {
      document.documentElement.style.setProperty('--safe-bottom', `${inset}px`);
    }, safeBottom);
  }

  await trigger(page).focus();
  await openSheet(page);
  await sheetSettled(page);
};

test("rests on the visible viewport's foot, above iOS Safari's floating toolbar, with its bottom corners rounded", async ({
  page,
  openFixture,
}) => {
  await page.addInitScript((covered) => {
    const height = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height');

    Object.defineProperty(VisualViewport.prototype, 'height', {
      get(this: VisualViewport) {
        return Number(height?.get?.call(this) ?? innerHeight) - covered;
      },
    });
  }, TOOLBAR);
  await openOptions(page, openFixture);

  expect(await sheetFoot(page)).toEqual({
    covered: TOOLBAR,
    lastShown: true,
    corner: '24px',
    border: '1px',
    padding: '12px',
  });
});

test("sits on the screen's edge where nothing covers it, its square foot making room for the home indicator", async ({
  page,
  openFixture,
}) => {
  await openOptions(page, openFixture, HOME_INDICATOR);

  expect(await sheetFoot(page)).toEqual({
    covered: 0,
    lastShown: true,
    corner: '0px',
    border: '0px',
    padding: `${12 + HOME_INDICATOR}px`,
  });
});
