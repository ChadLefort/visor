import type { Page } from '@playwright/test';
import { expect, test, typeSequence } from '@visor/testing/browser.fixture';

const control = (page: Page, text: string) =>
  page.locator('button, a').filter({ hasText: new RegExp(`^${text}$`) });

const focused = (page: Page, text: string) => expect(page.locator(':focus')).toHaveText(text);

const inside = (page: Page, selector: string) =>
  expect(page.locator(`${selector}:focus-within`)).toBeAttached();

const mode = (page: Page, value: string) =>
  expect(page.locator('#composer .markdown-editor')).toHaveAttribute('data-vim', value);

const timeline = (page: Page) => page.locator('#timeline');

const openDetails = async (page: Page) => {
  await page.locator('#details-toggle').click();
  await expect(page.locator('#details')).toBeAttached();
};

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./Panes.fixture.tsx', import.meta.url), { styles: false });
  await mode(page, 'insert');
});

test('Ctrl+K and Ctrl+J step through the stacked areas, into the composer’s normal mode', async ({
  page,
}) => {
  await timeline(page).focus();
  await page.keyboard.press('Control+k');
  await inside(page, '[data-vim-pane="run-header"]');
  await page.keyboard.press('Control+k');
  await inside(page, '#topbar');

  await timeline(page).focus();
  await page.keyboard.press('Control+j');
  await focused(page, 'Checklist');
  await page.keyboard.press('Control+j');
  await focused(page, 'Agents');
  await page.keyboard.press('Control+j');
  await inside(page, '#composer .cm-content');
  await mode(page, 'normal');

  // Normal mode moves on as a Neovim window does; insert mode keeps typing.
  await page.keyboard.press('Control+k');
  await focused(page, 'Agents');
  await page.keyboard.press('Control+j');
  await mode(page, 'normal');
  await page.keyboard.type('ihjkl');
  await page.keyboard.press('Control+k');
  await inside(page, '#composer');
  await expect(page.locator('#composer .cm-content')).toContainText('hjkl');
});

test('h, l, j and k move between a header’s controls, and the top bar’s', async ({ page }) => {
  await control(page, 'PROJ-1').focus();
  await page.keyboard.press('l');
  await focused(page, 'Status');
  await page.keyboard.press('l');
  await focused(page, 'PR #12');
  await page.keyboard.press('h');
  await focused(page, 'Status');
  // j and k take the nearest control a row down or up.
  await page.keyboard.press('j');
  await inside(page, 'section[data-vim-pane="run-header"]');
  await page.keyboard.press('k');
  await inside(page, 'header[data-vim-pane="run-header"]');
  await page.keyboard.press('Shift+G');
  await focused(page, 'Diff');
  await typeSequence(page, 'gg');
  await focused(page, 'PROJ-1');

  await control(page, 'Active runs').focus();
  await page.keyboard.press('l');
  await page.keyboard.press('l');
  await focused(page, 'Notifications');
});

test('the rail and the sidebar’s search row are panes, and Ctrl+L goes back', async ({ page }) => {
  await control(page, 'Chat one').focus();
  await page.keyboard.press('Control+h');
  await inside(page, '#rail');
  await page.keyboard.press('j');
  await focused(page, 'Projects');
  await page.keyboard.press('Shift+G');
  await focused(page, 'Settings');
  await page.keyboard.press('k');
  await focused(page, 'Development');
  await page.keyboard.press('Control+l');
  await focused(page, 'Chat one');
  await page.keyboard.press('Control+k');
  await inside(page, '#instance');
  // Its search field keeps typing, so l steps past it.
  await control(page, 'Instance').focus();
  await page.keyboard.press('l');
  await focused(page, 'Filter');
});

test('an open details panel is a pane, and a closed one is skipped', async ({ page }) => {
  await timeline(page).focus();
  await page.keyboard.press('Control+l');
  await expect(timeline(page)).toBeFocused();
  await openDetails(page);
  await timeline(page).focus();
  await page.keyboard.press('Control+l');
  await focused(page, 'Evidence');
  await page.keyboard.press('Control+h');
  await expect(timeline(page)).toBeFocused();
  await page.keyboard.press('Control+h');
  await focused(page, 'Chat one');
});

test('Ctrl+J reaches every stacked conversation pane from the top bar', async ({ page }) => {
  await control(page, 'Active runs').focus();

  for (const selector of [
    '[data-vim-pane="run-header"]',
    '#timeline',
    '#todos',
    '#agents',
    '#composer',
  ]) {
    await page.keyboard.press('Control+j');
    await inside(page, selector);
  }
});

test('row motions stay in details and pane motions restore its focused row', async ({ page }) => {
  await openDetails(page);
  await timeline(page).focus();
  await page.keyboard.press('Control+l');
  await focused(page, 'Evidence');

  for (let step = 0; step < 3; step++) await page.keyboard.press('j');

  await focused(page, 'History');

  for (let step = 0; step < 3; step++) await page.keyboard.press('k');

  await focused(page, 'Evidence');
  await page.keyboard.press('j');
  await focused(page, 'Files');
  await page.keyboard.press('Control+h');
  await expect(timeline(page)).toBeFocused();
  await page.keyboard.press('Control+l');
  await focused(page, 'Files');
});

test('Ctrl+L leaves a dialog’s tree inside a shadow root for the pane beside it', async ({
  page,
}) => {
  await page.evaluate(() => {
    const dialog = document.createElement('div');

    dialog.setAttribute('role', 'dialog');
    dialog.style.cssText = 'position: fixed; inset: 40px; display: flex; background: white';
    dialog.innerHTML =
      '<div role="region" aria-label="Files" style="width: 200px"><file-list></file-list></div>' +
      '<div role="region" aria-label="Diff" style="flex: 1"><button>Diff</button></div>';
    document.body.append(dialog);

    const host = dialog.querySelector('file-list');
    const shadow = host?.attachShadow({ mode: 'open' });

    if (shadow) shadow.innerHTML = '<button>Tree row</button>';

    shadow?.querySelector('button')?.focus();
  });
  await expect(page.getByRole('button', { name: 'Tree row' })).toBeFocused();
  await page.keyboard.press('Control+l');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Diff' })).toBeFocused();
});
