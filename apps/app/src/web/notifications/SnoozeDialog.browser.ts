import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  timezoneId: 'America/New_York',
});

const DATE = 'input[type="datetime-local"]';

// A sheet that has finished sliding in, sits on the screen's bottom edge and takes input.
const sheetReady = async (page: Page) => {
  await expect(
    page.locator('.bottom-sheet-overlay[data-expanded]:not([data-entering]) .bottom-sheet-content'),
  ).toBeAttached();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const sheet = document.querySelector('.bottom-sheet')?.getBoundingClientRect();

        if (!sheet || document.querySelector('.bottom-sheet-content [inert]')) return false;

        return (
          sheet.left >= 0 &&
          sheet.right <= innerWidth &&
          sheet.top >= 0 &&
          Math.abs(sheet.bottom - innerHeight) < 2
        );
      }),
    )
    .toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
};

const tapText = async (page: Page, text: string) => {
  await sheetReady(page);
  await page.getByRole('button', { name: text, exact: true }).tap();
};

const submit = async (page: Page) => {
  await sheetReady(page);
  await page.locator('button[type="submit"]').focus();
  await page.keyboard.press('Enter');
};

const openMenu = (page: Page) => page.locator('[data-context-menu]').click({ button: 'right' });

const choices = (page: Page) => page.locator('.snooze-choice');

const openSnooze = async (page: Page) => {
  await openMenu(page);
  await sheetReady(page);
  await expect(page.locator('[data-key="snooze"]')).toBeFocused();
  await expect(page.locator('.popover.context-menu')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(choices(page)).toHaveCount(5);
  await sheetReady(page);
  expect(
    await choices(page).evaluateAll((items) =>
      items.every((item) => {
        const rect = item.getBoundingClientRect();

        return (
          rect.left >= 0 &&
          rect.right <= innerWidth &&
          rect.top >= 0 &&
          rect.bottom <= innerHeight &&
          rect.width > 300 &&
          rect.height >= 44
        );
      }),
    ),
  ).toBe(true);
  expect(
    await page
      .locator('.snooze-return-time')
      .evaluateAll((items) => items.every((item) => item.textContent.length > 5)),
  ).toBe(true);
  await tapText(page, 'Choose date and time');
  await expect(page.locator(DATE)).toBeFocused();
};

const checkInvalidDates = async (page: Page, requests: unknown[]) => {
  for (const value of ['', '2020-01-01T09:00']) {
    await page.locator(DATE).fill(value);
    await submit(page);
    await expect(page.locator('body')).toContainText('Choose a valid date and time in the future.');
    expect(requests).toEqual([]);
    await expect(page.locator(DATE)).toBeFocused();
  }
};

const checkRetry = async (page: Page, state: { fail: boolean }, requests: unknown[]) => {
  const value = '2099-01-05T09:30';

  await page.locator(DATE).fill(value);
  await submit(page);
  await expect(page.locator('body')).toContainText('Try again locally.');
  expect(requests).toEqual([{ key: 'chat-fixture', until: '2099-01-05T14:30:00.000Z' }]);
  await expect(page.locator('input').first()).toHaveValue(value);
  state.fail = false;
  await submit(page);
  await expect(page.locator('.snooze-choices')).toHaveCount(0);
  expect(requests).toHaveLength(2);
};

const checkMenuNavigation = async (page: Page) => {
  await openMenu(page);
  await sheetReady(page);
  await expect(page.locator('[data-key="snooze"]')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-key="child"]')).toBeFocused();
  await sheetReady(page);
  await expect(page.locator('.popover')).toHaveCount(0);
  await tapText(page, 'Back');
  await expect(page.locator('[data-key="snooze"]')).toBeFocused();
  await sheetReady(page);
  await page.keyboard.press('Enter');
  await expect(choices(page)).toHaveCount(5);
  await sheetReady(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.bottom-sheet')).toHaveCount(0);
};

const checkDesktop = async (page: Page) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openMenu(page);
  await expect(page.locator('.popover.context-menu [data-key="snooze"]')).toBeAttached();
  await page.keyboard.press('Enter');
  await expect(page.locator('.confirm-modal.snooze-modal')).toBeAttached();
  await expect(page.locator('.bottom-sheet')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.snooze-modal')).toHaveCount(0);
};

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`with reduced motion ${reducedMotion}`, () => {
    test.use({ reducedMotion });

    test('mobile sheets settle before menu focus and recover from invalid custom dates and request failure', async ({
      page,
      openFixture,
    }) => {
      const requests: unknown[] = [];
      const state = { fail: true };

      await fakeBackend(page, async (request) => {
        if (new URL(request.url).pathname !== '/api/conversations/snooze') return;

        const body = (await request.json()) as { key: string; until?: string };

        requests.push(body);

        if (state.fail) return Response.json({ error: 'Try again locally.' }, { status: 503 });

        return Response.json({ key: body.key, snoozedUntil: body.until });
      });
      await openFixture(new URL('./SnoozeDialog.fixture.tsx', import.meta.url));
      await openSnooze(page);
      await checkInvalidDates(page, requests);
      await checkRetry(page, state, requests);
      await checkMenuNavigation(page);
      await checkDesktop(page);
    });
  });
}
