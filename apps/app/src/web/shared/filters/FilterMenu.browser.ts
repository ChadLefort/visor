import type { Locator, Page } from '@playwright/test';
import { expect, sheetSettled, test } from '@visor/testing/browser.fixture';

// The desktop popovers do the same in process, in FilterMenu.test.tsx; phones get sheets.
test.use({ viewport: { width: 390, height: 740 }, reducedMotion: 'reduce' });

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./FilterMenu.fixture.tsx', import.meta.url));
  await expect(page.locator('output')).toBeAttached();
});

// A sheet that has finished entering.
const SHEET = '.bottom-sheet-overlay[data-expanded]:not([data-entering])';
const SIDEBAR = '.conversation-filter-trigger';
const CHIPS = 'button[aria-label^="Show crons"]';
const REPOSITORY = 'button[aria-label^="Repository"]';
const empty = { state: [], repository: [], shown: [], query: 'release' };

const chosen = async (page: Page) =>
  JSON.parse((await page.locator('output').textContent()) ?? 'null');

const until = (page: Page, expected: Record<string, unknown>) =>
  expect.poll(() => chosen(page)).toEqual(expected);

const option = (page: Page, name: string) =>
  page.getByRole('menuitemcheckbox').filter({
    has: page.locator('[slot=label]').getByText(name, { exact: true }),
  });

const openMenu = async (page: Page, trigger: string) => {
  await page.locator(trigger).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await sheetSettled(page);
};

const closeMenu = async (page: Page, trigger: string) => {
  await sheetSettled(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator(trigger)).toBeFocused();
};

const clear = (page: Page, control: string) =>
  page
    .locator(`.filter-control:has(> ${control})`)
    .getByRole('button', { name: 'Clear filters' })
    .click();

const toggleSidebar = async (page: Page) => {
  await openMenu(page, SIDEBAR);
  await expect(page.locator('.filter-menu [role=group]')).toHaveCount(2);
  await option(page, 'Needs attention').click();
  await until(page, { ...empty, state: ['attention'] });
  await option(page, 'Discord').click();
  await until(page, { ...empty, state: ['attention', 'discord'] });
  await expect(page.locator('[role=menuitemcheckbox][aria-checked=true] [slot=label]')).toHaveText([
    'Needs attention',
    'Discord',
  ]);
  await option(page, 'Needs attention').click();
  await until(page, { ...empty, state: ['discord'] });

  // Space and Enter both toggle, and neither closes the menu.
  await option(page, 'Working').focus();
  await page.keyboard.press(' ');
  await until(page, { ...empty, state: ['working', 'discord'] });
  await page.keyboard.press('Enter');
  await until(page, { ...empty, state: ['discord'] });
  await expect(page.getByRole('menu')).toBeVisible();
  await closeMenu(page, SIDEBAR);
};

const clearSidebar = async (page: Page) => {
  const trigger = page.locator(SIDEBAR);

  await expect(trigger).toHaveAttribute('aria-label', 'Filter conversations: Discord');
  await expect(trigger.locator('.filter-trigger-count')).toHaveText('1');
  await page.locator('.sidebar-search').getByRole('button', { name: 'Clear filters' }).click();
  await until(page, empty);
  await expect(trigger).toBeFocused();
  await expect(page.locator('.filter-trigger-count')).toHaveCount(0);
};

const summarizeChips = async (page: Page) => {
  const trigger = page.locator(CHIPS);

  await openMenu(page, CHIPS);
  await option(page, 'Needs attention').click();
  await option(page, 'Working').click();
  await until(page, { ...empty, shown: ['attention', 'working'] });
  await expect(trigger).toHaveText('Needs attention, Working');
  await option(page, 'Discord').click();
  await until(page, { ...empty, shown: ['attention', 'working', 'discord'] });
  await expect(trigger).toHaveText('3 selected');
  await closeMenu(page, CHIPS);
  await expect(trigger).toHaveAttribute(
    'aria-label',
    'Show crons: Needs attention, Working, Discord',
  );
  // The chips' clear leaves the sidebar's choices and the search alone.
  await clear(page, CHIPS);
  await until(page, empty);
};

test('toggles several filters with the sheet left open, summarizes and clears them at 390px', async ({
  page,
}) => {
  await until(page, empty);
  await expect(page.locator('.bottom-sheet')).toHaveCount(0);
  await toggleSidebar(page);
  await clearSidebar(page);
  await summarizeChips(page);
});

// The sheet fits the screen and scrolls itself, and each row lines up with the title and keeps its
// count clear of the label and check.
const fitsTheScreen = (content: Locator) =>
  content.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const title = document.querySelector('.bottom-sheet-heading h2')?.getBoundingClientRect();
    const rows = Array.from(element.querySelectorAll('[role=menuitemcheckbox]'));

    const box = (row: Element, selector: string) => {
      const found = row.querySelector(selector);

      if (!found) throw new Error(`A row has no ${selector}.`);

      return found.getBoundingClientRect();
    };

    return (
      !!title &&
      element.scrollHeight > element.clientHeight &&
      element.scrollWidth <= element.clientWidth &&
      bounds.left >= 0 &&
      bounds.right <= innerWidth &&
      bounds.bottom <= innerHeight + 1 &&
      !document.querySelector('.filter-popover') &&
      rows.every((row) => {
        const label = box(row, '[slot=label]');
        const count = box(row, '.filter-chip-count');
        const check = box(row, '.filter-option-check');

        return (
          Math.abs(label.left - title.left) < 1 &&
          label.right + 7 <= count.left &&
          (check.width === 0 || check.right + 7 <= count.left) &&
          count.right <= bounds.right
        );
      })
    );
  });

const openRepositories = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 740 });
  await page.locator(REPOSITORY).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(SHEET)).toBeVisible();
  expect(await fitsTheScreen(page.locator('.bottom-sheet-content'))).toBe(true);
};

const chooseLastRepositories = async (page: Page) => {
  const active = page.locator('[role=menuitemcheckbox]:focus');

  await expect(page.locator('[role=menu]:focus-within')).toBeAttached();
  await page.getByRole('menuitemcheckbox').first().focus();
  await page.keyboard.press('End');
  await expect(active).toHaveAttribute('data-key', 'owner/project-36');
  await expect(active).toBeInViewport({ ratio: 1 });
  await expect(active.locator('.filter-chip-count')).toHaveText('36');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press(' ');
  await until(page, { ...empty, repository: ['owner/project-35', 'owner/project-36'] });
  await page.keyboard.press('Escape');
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
  await expect(page.locator(REPOSITORY)).toBeFocused();
};

const checkSelectionAndClear = async (page: Page) => {
  await page.keyboard.press('Enter');
  await expect(page.locator(`${SHEET} [aria-checked=true] .lucide-check`)).toHaveCount(2);
  await sheetSettled(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
  await clear(page, REPOSITORY);
  await until(page, empty);
  await expect(page.locator(REPOSITORY)).toBeFocused();
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
};

test('opens long mobile filters as sheets with keyboard selection, counts and independent clearing', async ({
  page,
}) => {
  for (const width of [390, 320]) {
    await openRepositories(page, width);
    await chooseLastRepositories(page);
    await checkSelectionAndClear(page);
  }
});
