import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { Page } from '@playwright/test';
import { expandMedia } from '@visor/testing/browser-builds.fixture';
import { expect, test, typeSequence } from '@visor/testing/browser.fixture';

const control = (page: Page, text: string) =>
  page.locator('button, a').filter({ hasText: new RegExp(`^${text}$`) });

const focused = (page: Page, text: string) => expect(page.locator(':focus')).toHaveText(text);

const inside = (page: Page, selector: string) =>
  expect(page.locator(`${selector}:focus-within`)).toBeAttached();

const mode = (page: Page, value: string) =>
  expect(page.locator('#composer .markdown-editor')).toHaveAttribute('data-vim', value);

const timeline = (page: Page) => page.locator('#timeline');

// The fixture lays itself out without its stylesheets, so the dim's own is added, with its
// breakpoint spelled out as the build does and without the import that names it.
const VIM_CSS = expandMedia(
  readFileSync(
    fileURLToPath(new URL('../../../../../packages/ui/src/vim/assets/vim.css', import.meta.url)),
    'utf8',
  ),
).replace(/@import[^;]*;/g, '');

const RUN_HEADER = ['header[data-vim-pane="run-header"]', 'section[data-vim-pane="run-header"]'];

const AREAS = [
  '#rail',
  '#instance',
  '[data-vim-pane="sidebar-lists"]',
  '#topbar',
  ...RUN_HEADER,
  '#toolbar',
  '#conversation',
  '#todos',
  '#agents',
  '#composer',
];

// How strong an area draws, through every opacity above it.
const strength = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => {
      let value = 1;

      for (let node: Element | null = element; node; node = node.parentElement)
        value *= Number(getComputedStyle(node).opacity);

      return value;
    });

// The areas a pane key landed in at full strength, and those around them dimmed.
const spotlit = async (page: Page, lit: readonly string[], dimmed: readonly string[]) => {
  for (const selector of lit) await expect.poll(() => strength(page, selector)).toBe(1);

  for (const selector of dimmed)
    await expect.poll(() => strength(page, selector)).toBeLessThan(0.75);
};

const undimmed = (page: Page) => spotlit(page, AREAS, []);

const outline = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => getComputedStyle(element).outlineStyle);

// What has focus draws a ring, unless it's a pane's own view a pane key focused.
const ringed = (page: Page, ring: boolean) =>
  ring
    ? expect.poll(() => outline(page, ':focus')).not.toBe('none')
    : expect.poll(() => outline(page, ':focus')).toBe('none');

const openDetails = async (page: Page) => {
  await page.locator('#details-toggle').click();
  await expect(page.locator('#details')).toBeAttached();
};

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./Panes.fixture.tsx', import.meta.url), { styles: false });
  await page.addStyleTag({ content: VIM_CSS });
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

test('a pane hidden and shown again is between the panes around it again', async ({ page }) => {
  // The sidebar's search row and lists, hidden as a collapsed sidebar's are.
  const showLists = (shown: boolean) =>
    page.locator('#instance').evaluate(
      (instance, display) => {
        if (instance.parentElement) instance.parentElement.style.display = display;
      },
      shown ? 'flex' : 'none',
    );

  await showLists(false);
  await timeline(page).focus();
  await page.keyboard.press('Control+h');
  await inside(page, '#rail');
  await page.keyboard.press('Control+l');
  await expect(timeline(page)).toBeFocused();

  await showLists(true);
  await page.keyboard.press('Control+h');
  await focused(page, 'Chat one');
  await page.keyboard.press('Control+h');
  await inside(page, '#rail');

  await showLists(false);
  await timeline(page).focus();
  await page.keyboard.press('Control+h');
  await inside(page, '#rail');
  await showLists(true);
  // Level with the rail's first control, the search row's.
  await page.keyboard.press('Control+l');
  await focused(page, 'Instance');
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
  await timeline(page).focus();
  await typeSequence(page, ' ws');
  await spotlit(page, ['[data-vim-pane="sidebar-lists"]'], ['#conversation']);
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
  // Opening it lifted the dim, and moving between its panes doesn't bring it back.
  await spotlit(page, [...AREAS, '[role="dialog"] [aria-label="Files"]'], []);
});

test('a pane’s own view in a dialog keeps its ring, as nothing dims there', async ({ page }) => {
  await page.evaluate(() => {
    const dialog = document.createElement('div');

    dialog.setAttribute('role', 'dialog');
    dialog.style.cssText = 'position: fixed; inset: 40px; display: flex; background: white';
    dialog.innerHTML =
      '<div role="region" aria-label="Files" style="width: 200px"><button>Tree row</button></div>' +
      '<div id="preview" data-vim-pane data-vim-scroll tabindex="-1" style="flex: 1; overflow: auto">' +
      '<p style="height: 2000px">Preview</p></div>';
    document.body.append(dialog);
    dialog.querySelector('button')?.focus();
  });
  await page.keyboard.press('Control+l');
  await expect(page.locator('#preview')).toBeFocused();
  await ringed(page, true);
  await spotlit(page, [...AREAS, '#preview'], []);
});

const dimmedRoot = (page: Page) => page.locator('html[data-vim-dimmed]');

test('the dim can’t outlast the pane it landed in, or Vim mode', async ({ page }) => {
  await openDetails(page);
  await timeline(page).focus();
  await typeSequence(page, ' wd');
  await spotlit(page, ['#details'], ['#conversation']);
  await expect(dimmedRoot(page)).toHaveCount(1);
  // Gone as the pane goes, as a route change takes it.
  await page.evaluate(() => document.querySelector('#details')?.remove());
  await undimmed(page);
  await page.keyboard.press('j');
  await expect(dimmedRoot(page)).toHaveCount(0);

  await typeSequence(page, ' ws');
  await spotlit(page, ['[data-vim-pane="sidebar-lists"]'], ['#conversation']);
  await page.evaluate('window.setVimMode(false)');
  await expect(dimmedRoot(page)).toHaveCount(0);
  await undimmed(page);
});

test('Space w goes to each area, and to each part of the run header’s pane', async ({ page }) => {
  await timeline(page).focus();
  await typeSequence(page, ' wn');
  await inside(page, '#rail');
  await spotlit(page, ['#rail'], ['#instance', '#topbar', '#conversation']);
  await typeSequence(page, ' ws');
  await focused(page, 'Chat one');
  await typeSequence(page, ' wt');
  await inside(page, '#topbar');
  await typeSequence(page, ' wl');
  await focused(page, 'PROJ-1');
  await spotlit(page, RUN_HEADER, ['#toolbar', '#conversation', '#topbar']);
  await typeSequence(page, ' wa');
  await focused(page, 'Details');
  await spotlit(page, ['#toolbar'], [...RUN_HEADER, '#conversation']);
  await typeSequence(page, ' wc');
  await expect(timeline(page)).toBeFocused();
  await spotlit(page, ['#conversation'], ['#toolbar', '#composer', '#rail']);
  await typeSequence(page, ' wi');
  await inside(page, '#composer .cm-content');
  await mode(page, 'normal');
  await spotlit(page, ['#composer'], ['#conversation', '#agents']);

  // A closed details panel has no key; an open one does.
  await typeSequence(page, ' wd');
  await inside(page, '#composer');
  await openDetails(page);
  await typeSequence(page, ' wd');
  await focused(page, 'Evidence');
  await spotlit(page, ['#details'], ['#conversation', '#composer']);
});

test('Space w lands where focus last was in a pane', async ({ page }) => {
  await control(page, 'Chat two').focus();
  await typeSequence(page, ' wc');
  await expect(timeline(page)).toBeFocused();
  await typeSequence(page, ' ws');
  await focused(page, 'Chat two');
});

test('a pane’s own view draws no ring when a pane key focuses it, and its rows keep theirs', async ({
  page,
}) => {
  await timeline(page).focus();
  await page.keyboard.press('Control+h');
  await focused(page, 'Chat one');
  await ringed(page, true);
  await page.keyboard.press('Control+l');
  await expect(timeline(page)).toBeFocused();
  await ringed(page, false);
  // Still none once you act in it and the dim lifts.
  await page.keyboard.press('j');
  await undimmed(page);
  await ringed(page, false);
  await page.keyboard.press('Control+h');
  await focused(page, 'Chat one');
  await ringed(page, true);
  await typeSequence(page, ' wc');
  await expect(timeline(page)).toBeFocused();
  await ringed(page, false);

  for (const [keys, text] of [
    [' wn', 'Chat'],
    [' wt', 'Active runs'],
    [' wa', 'Details'],
  ]) {
    await typeSequence(page, keys);
    await focused(page, text);
    await ringed(page, true);
  }
});

test('the areas around where a pane key lands dim, and another pane key moves the dim', async ({
  page,
}) => {
  await timeline(page).focus();
  await undimmed(page);
  await page.keyboard.press('Control+k');
  await spotlit(
    page,
    [...RUN_HEADER, '#toolbar'],
    ['#conversation', '#rail', '#topbar', '#composer'],
  );

  // Control on its own doesn't lift it, so holding it between moves doesn't flicker.
  await page.keyboard.down('Control');
  await spotlit(page, ['#toolbar'], ['#conversation']);
  await page.keyboard.press('k');
  await page.keyboard.up('Control');
  await spotlit(page, ['#topbar'], [...RUN_HEADER, '#conversation', '#rail']);

  // An area no Space w key goes to dims the rest just the same.
  await timeline(page).focus();
  await page.keyboard.press('Control+j');
  await spotlit(page, ['#todos'], ['#conversation', '#agents', '#composer', '#topbar']);
});

const ACTIONS: Record<string, { land: string; act: (page: Page) => Promise<unknown> }> = {
  'typing in a field': { land: ' wi', act: (page) => page.keyboard.type('ix') },
  'a row motion': { land: ' ws', act: (page) => page.keyboard.press('j') },
  Enter: { land: ' wn', act: (page) => page.keyboard.press('Enter') },
  'a click': { land: ' wn', act: (page) => control(page, 'Projects').click() },
  'a wheel scroll': {
    land: ' wc',
    act: async (page) => {
      await page.mouse.move(600, 400);
      await page.mouse.wheel(0, 200);
    },
  },
  Tab: { land: ' ws', act: (page) => page.keyboard.press('Tab') },
  Escape: { land: ' wt', act: (page) => page.keyboard.press('Escape') },
};

for (const [name, { land, act }] of Object.entries(ACTIONS))
  test(`${name} lifts the dim around where a pane key landed`, async ({ page }) => {
    await timeline(page).focus();
    await typeSequence(page, land);
    await expect.poll(() => strength(page, '#agents')).toBeLessThan(0.75);
    await act(page);
    await undimmed(page);
  });

test('a menu opened beside the page isn’t dimmed, and focus moving into it lifts the dim', async ({
  page,
}) => {
  await timeline(page).focus();
  await typeSequence(page, ' ws');
  await page.evaluate(() => {
    const menu = document.createElement('div');

    menu.id = 'menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = '<div role="menuitem" tabindex="-1">Rename</div>';
    document.body.append(menu);
  });
  await spotlit(page, ['[data-vim-pane="sidebar-lists"]', '#menu'], ['#conversation', '#rail']);
  await page.getByRole('menuitem').focus();
  await spotlit(page, [...AREAS, '#menu'], []);
});

test('nothing dims on a phone’s layout', async ({ page }) => {
  await timeline(page).focus();
  await typeSequence(page, ' ws');
  await spotlit(page, ['[data-vim-pane="sidebar-lists"]'], ['#conversation']);
  await page.setViewportSize({ width: 760, height: 900 });
  await undimmed(page);
});
