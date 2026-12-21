// Chrome for what happy-dom can't give: trusted key events, which the palette's Vim prompt
// and picker keys answer only to, the Vim pane moves' layout and the narrow viewport's geometry.
import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';

import { expectVimRing } from '~/web/vim/vim-ring.fixture';

const search = (page: Page) => page.locator('.command-palette-search input');
const row = (page: Page, key: string) => page.locator(`[data-key="${key}"]`);
const focusedRow = (page: Page, key: string) => page.locator(`[data-key="${key}"][data-focused]`);
const overlay = (page: Page) => page.locator('.command-palette-overlay');
const filter = (page: Page) => page.locator('.command-palette-filters [aria-checked=true]');

const inNormal = (page: Page) =>
  expect(page.locator('.command-palette-header')).toHaveAttribute('data-vim-mode', 'normal');

const open = async (page: Page) => {
  await page.locator('main > button').click();
  await expect(search(page)).toBeAttached();
  await expect(search(page)).not.toBeFocused();
  await search(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.command-palette-list [data-focused]')).toBeAttached();
};

const chooseCategory = async (page: Page, category: string) => {
  const exactly = new RegExp(`^${category}$`, 'i');

  await page.locator('.command-palette-filters button').filter({ hasText: exactly }).click();
  await expect(filter(page)).toHaveText(exactly);
  await search(page).focus();
};

const mac = (page: Page) => page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.userAgent));

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./CommandPalette.fixture.tsx', import.meta.url));
  await expect(page.locator('main > button')).toBeAttached();
});

test('keeps configured shortcuts and Vim result navigation, and opens the key guide from its result', async ({
  page,
}) => {
  const action = () => page.evaluate(() => document.body.dataset.action);

  await open(page);
  await chooseCategory(page, 'actions');
  await expect(row(page, 'fixture.find-files').locator('kbd')).toHaveText(
    (await mac(page)) ? '⌥F' : 'Alt+F',
  );
  await expect(row(page, 'keys.guide').locator('kbd')).toHaveText('Space h');
  await page.keyboard.insertText('files');
  await expect(focusedRow(page, 'fixture.find-files')).toBeAttached();
  await page.keyboard.press('Escape');
  await inNormal(page);
  await page.keyboard.press('j');
  await expect(search(page)).toHaveValue('files');
  await page.keyboard.press('Enter');
  await expect(overlay(page)).toHaveCount(0);
  expect(await action()).toBe('find-files');

  await open(page);
  await chooseCategory(page, 'actions');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(focusedRow(page, 'fixture.find-files')).toBeAttached();
  await page.keyboard.press('Control+l');
  await expect(focusedRow(page, 'fixture.search-code')).toBeAttached();
  await page.keyboard.press('Escape');
  await inNormal(page);
  await page.keyboard.press('k');
  await expect(focusedRow(page, 'fixture.find-files')).toBeAttached();
  await page.keyboard.press('j');
  await expect(focusedRow(page, 'fixture.search-code')).toBeAttached();
  await page.locator('.command-palette-open').click();
  await expect(overlay(page)).toHaveCount(0);
  expect(await action()).toBe('search-code');

  await open(page);
  await page.keyboard.insertText('Show all keys');
  await expect(focusedRow(page, 'keys.guide')).toBeAttached();
  await page.locator('.command-palette-open').click();
  await expect(overlay(page)).toHaveCount(0);
  await expect(page.locator('.key-guide')).toContainText('Space h');
  await page.locator('.key-guide [aria-label="Close"]').click();
  await expect(page.locator('.key-guide')).toHaveCount(0);
  await expect(page.locator('main > button')).toBeFocused();
});

test('with Vim on, the prompt selects in visual mode, whose Esc goes back to normal and keeps it open', async ({
  page,
}) => {
  const header = page.locator('.command-palette-header');
  const ring = page.locator('.command-palette-search');

  await open(page);
  await page.keyboard.insertText('find files');
  await page.keyboard.press('Escape');
  await page.keyboard.press('0');
  await page.keyboard.press('v');
  await page.keyboard.press('e');
  await expect(header).toHaveAttribute('data-vim-mode', 'visual');
  await expectVimRing(ring, 'visual');
  expect(
    await search(page).evaluate((input: HTMLInputElement) => [
      input.selectionStart,
      input.selectionEnd,
    ]),
  ).toEqual([0, 4]);

  await page.keyboard.press('Escape');
  await expect(header).toHaveAttribute('data-vim-mode', 'normal');
  await expectVimRing(ring, 'normal');
  await expect(overlay(page)).toHaveCount(1);
  await page.keyboard.press('V');
  await expect(header).toHaveAttribute('data-vim-mode', 'visual-line');
  await expectVimRing(ring, 'visual-line');
  await page.keyboard.press('d');
  await expect(search(page)).toHaveValue('');
  await expect(header).toHaveAttribute('data-vim-mode', 'normal');
});

test('opens a result row clicked with the mouse', async ({ page }) => {
  await open(page);
  await page.keyboard.insertText('Work');
  await row(page, 'view-work').click();
  await expect(overlay(page)).toHaveCount(0);
  await expect(page.locator('output')).toHaveText('/work');
});

test.describe('in a narrow viewport', () => {
  test.use({ viewport: { width: 390, height: 900 } });

  test('keeps the palette and active results inside a narrow viewport', async ({ page }) => {
    await open(page);
    await chooseCategory(page, 'actions');
    await page.keyboard.press('End');
    await expect(focusedRow(page, 'settings')).toBeAttached();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const box = (selector: string) =>
            document.querySelector(selector)?.getBoundingClientRect();

          const palette = box('.command-palette');
          const settings = box('[data-key="settings"]');
          const list = box('.command-palette-list');

          return (
            !!palette &&
            !!settings &&
            !!list &&
            palette.left >= 0 &&
            palette.right <= innerWidth &&
            palette.bottom <= innerHeight &&
            settings.top >= list.top &&
            settings.bottom <= list.bottom &&
            document.documentElement.scrollWidth <= innerWidth
          );
        }),
      )
      .toBe(true);
  });
});

test('with Vim on, the search field, filters and results are panes, and H and L pick a filter', async ({
  page,
}) => {
  const header = page.locator('.command-palette-header');
  const filters = page.locator('.command-palette-filters :focus');

  await open(page);
  await page.keyboard.press('Escape');
  await expect(header).toHaveAttribute('data-vim-mode', 'normal');
  await page.keyboard.press('Control+j');
  await expect(filters).toBeAttached();
  await page.keyboard.press('Shift+L');
  await expect(filter(page)).not.toHaveText('All');
  await page.keyboard.press('Shift+H');
  await expect(filter(page)).toHaveText('All');

  // The results move from the search field, so Ctrl+J lands there in normal mode.
  await page.keyboard.press('Control+j');
  await expect(search(page)).toBeFocused();
  await expect(header).toHaveAttribute('data-vim-mode', 'normal');

  const active = page.locator('.command-palette-list [aria-selected=true]');
  const first = (await active.textContent()) ?? '';

  // Off macOS Ctrl+K is the fixture's Search code, which wins over the pane key, so Ctrl+W k.
  const onMac = await mac(page);

  const paneUp = async () => {
    if (onMac) return page.keyboard.press('Control+k');

    await page.keyboard.press('Control+w');
    await page.keyboard.press('k');
  };

  await page.keyboard.press('j');
  await expect(active).not.toHaveText(first);
  await paneUp();
  await expect(filters).toBeAttached();
  await paneUp();
  await expect(search(page)).toBeFocused();
  await paneUp();
  await expect(search(page)).toBeFocused();
});
