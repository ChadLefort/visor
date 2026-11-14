import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

const focused = (page: Page, selector: string) => expect(page.locator(selector)).toBeFocused();

const focusInside = (page: Page, selector: string) =>
  expect(page.locator(`${selector}:focus-within`)).toBeAttached();

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./Discovery.fixture.tsx', import.meta.url), { styles: false });
  await expect(page.locator('#header-one')).toBeVisible();
});

test('headers, navs, sections and footers are panes without marking', async ({ page }) => {
  await page.locator('#header-one').focus();
  // A found header is a row of controls.
  await page.keyboard.press('l');
  await focused(page, '#header-two');
  await page.keyboard.press('Control+j');
  await focusInside(page, 'nav');
  await page.keyboard.press('l');
  await expect(page.getByRole('link', { name: 'Right link', exact: true })).toBeFocused();
  await page.keyboard.press('Control+j');
  await focused(page, '#left-button');
  await page.keyboard.press('Control+l');
  // The card's header inside the section isn't a pane of its own.
  await focused(page, '#card-button');
  await page.keyboard.press('Control+h');
  await focused(page, '#left-button');
  // The folded toolbar isn't a pane, so the footer comes next.
  await page.keyboard.press('Control+j');
  await focused(page, '#open-dialog');
});

test('H and L pick the previous and next tab, wrapping', async ({ page }) => {
  const selected = page.locator('[role=tab][aria-selected=true]');

  await page.locator('#left-button').focus();
  await page.keyboard.press('Shift+L');
  await expect(selected).toHaveText('Two');
  await page.keyboard.press('Shift+H');
  await page.keyboard.press('Shift+H');
  await expect(selected).toHaveText('Three');
  // Focus stays where it was.
  await focused(page, '#left-button');
});

test('an open dialog’s panes are the only ones', async ({ page }) => {
  await page.locator('#open-dialog').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.locator('#dialog-header').focus();
  await page.keyboard.press('Control+j');
  await focusInside(page, '[role=listbox]');
  await page.keyboard.press('Control+j');
  await focused(page, '#dialog-footer');
  await page.keyboard.press('Control+j');
  await focused(page, '#dialog-footer');
  await page.keyboard.press('Control+k');
  await focusInside(page, '[role=listbox]');
  await page.keyboard.press('Control+k');
  await focused(page, '#dialog-header');
  await page.keyboard.press('Control+k');
  await focused(page, '#dialog-header');
});
