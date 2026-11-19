import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

const focused = (page: Page, text: string) => expect(page.locator(':focus')).toHaveText(text);

const inside = (page: Page, selector: string) =>
  expect(page.locator(`${selector}:focus-within`)).toBeAttached();

const mode = (page: Page, value: string) =>
  expect(page.locator('.composer')).toHaveAttribute('data-vim', value);

const timeline = (page: Page) => page.locator('#timeline');

const header = '.conversation-panel [data-vim-pane="run-header"]';

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./ProjectChat.fixture.tsx', import.meta.url), { styles: false });
  await mode(page, 'insert');
  await expect(page.locator('.composer .cm-content[data-vim-pane-focus]')).toBeAttached();
});

test('Ctrl+K from the transcript reaches the run header’s chips, never main-content', async ({
  page,
}) => {
  await timeline(page).focus();
  await page.keyboard.press('Control+k');
  await focused(page, 'PROJ-5283');
  await page.keyboard.press('l');
  await focused(page, 'Ready to Release');
  await page.keyboard.press('l');
  await focused(page, 'bookshop#1326');
  await page.keyboard.press('j');
  await inside(page, header);
  // Only pane keys leave the header, even at its last row.
  await page.keyboard.press('j');
  await inside(page, header);
  await page.keyboard.press('Control+j');
  await expect(timeline(page)).toBeFocused();

  // Even from main-content itself, as a click on empty space leaves it, the panes stay in reach.
  await page.locator('#main-content').focus();
  await page.keyboard.press('Control+k');
  await inside(page, '#topbar');
  await page.keyboard.press('Control+j');
  await inside(page, '[data-vim-pane="run-header"]');
  await expect(page.locator('#main-content')).not.toBeFocused();
});

test('the composer’s toolbar reaches the chat’s + Link with l, which opens the link picker', async ({
  page,
}) => {
  const link = page
    .locator('.composer-toolbar')
    .getByRole('button', { name: 'Link a todo, event, ticket or pull request' });

  await timeline(page).focus();
  await page.keyboard.press('Control+j');
  await mode(page, 'normal');
  await page.keyboard.press('j');
  await inside(page, '.composer-toolbar');

  for (
    let step = 0;
    step < 6 && !(await link.evaluate((button) => button === document.activeElement));
    step++
  )
    await page.keyboard.press('l');

  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('searchbox', { name: 'Search todos, events, tickets and pull requests' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(link).toBeFocused();
});

test('the composer’s toolbar is a row below its text, from normal mode', async ({ page }) => {
  await timeline(page).focus();
  await page.keyboard.press('Control+j');
  await inside(page, '.composer .cm-content');
  await mode(page, 'normal');

  await page.keyboard.press('j');
  await inside(page, '.composer-toolbar');

  const first = await page.locator(':focus').textContent();

  await page.keyboard.press('l');
  await expect(page.locator(':focus')).not.toHaveText(first ?? '');
  await page.keyboard.press('Escape');
  await inside(page, '.composer .cm-content');
  await mode(page, 'normal');

  await page.keyboard.press('Control+j');
  await inside(page, '.composer-toolbar');
  await page.keyboard.press('k');
  await inside(page, '.composer-toolbar');
  await page.keyboard.press('Control+k');
  await inside(page, '.composer .cm-content');
  await mode(page, 'normal');

  // Insert mode keeps typing j and k as text.
  await page.keyboard.press('i');
  await mode(page, 'insert');
  await page.keyboard.press('j');
  await page.keyboard.press('k');
  await expect(page.locator('.composer .cm-content')).toContainText('jk');
  await inside(page, '.composer .cm-content');
});
