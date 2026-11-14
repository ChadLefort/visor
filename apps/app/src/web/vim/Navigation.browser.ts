import type { Page } from '@playwright/test';
import { expect, test, typeSequence } from '@visor/testing/browser.fixture';
import * as z from 'zod';

type State = {
  commands: number;
  presses: number;
  pending: boolean;
  enabled: boolean;
  saved: boolean;
};

const state = async (page: Page): Promise<State> =>
  JSON.parse((await page.locator('#state').textContent()) ?? '{}');

// Waits for the fixture's counters and flags to read `expected`, as a key's effect lands.
const until = (page: Page, expected: Partial<State>) =>
  expect.poll(() => state(page)).toMatchObject(expected);

const focus = (page: Page, selector: string) => page.locator(selector).first().focus();

const focused = (page: Page, selector: string) => expect(page.locator(selector)).toBeFocused();

const SavedSchema = z.object({ state: z.object({ vim: z.boolean() }) });

const savedPreference = async (page: Page) => {
  const saved = await page.evaluate(() => localStorage.getItem('visor:preferences:app'));

  return SavedSchema.parse(JSON.parse(saved ?? 'null')).state.vim;
};

const editorInserting = (page: Page) => page.evaluate('window.editorInserting()');

const scrollTop = (page: Page) => page.locator('#main-content').evaluate((main) => main.scrollTop);

const editorText = (page: Page) => page.locator('.cm-content');

test.beforeEach(async ({ page, openFixture }) => {
  // Its layout is the fixture's own inline grid, unstyled.
  await openFixture(new URL('./Navigation.fixture.tsx', import.meta.url), { styles: false });
  await expect.poll(() => editorInserting(page)).toBe(true);
});

test('leader works on focused buttons, links and rows without activating them', async ({
  page,
}) => {
  for (const [index, selector] of ['#action', '#link', '#side-two', '[role=tab]'].entries()) {
    await focus(page, selector);
    await typeSequence(page, ' e');
    await until(page, { commands: index + 1 });
    expect((await state(page)).presses).toBe(0);
  }

  await focus(page, '#action');
  await page.keyboard.press('Enter');
  await until(page, { presses: 1 });
  await page.keyboard.press(' ');
  await until(page, { pending: true });
  await page.keyboard.press('Escape');
  await until(page, { pending: false });
  await focused(page, '#action');
});

test('leader preserves text, native selection, menus, dialogs and editor insert mode', async ({
  page,
}) => {
  await focus(page, '#input');
  await typeSequence(page, ' hjkl e');
  await expect(page.locator('#input')).toHaveValue(' hjkl e');
  await focus(page, '#checkbox');
  await page.keyboard.press(' ');
  await expect(page.locator('#checkbox')).toBeChecked();

  await focus(page, '[role=option]');
  await page.keyboard.press('j');
  await page.keyboard.press(' ');
  await expect(page.locator('[role=option]:focus')).toHaveAttribute('aria-selected', 'true');

  await focus(page, '#menu-trigger');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role=menu]:focus-within')).toBeAttached();
  await page.keyboard.press('j');
  await expect(page.getByRole('menuitem', { name: 'Second action' })).toBeFocused();
  await page.keyboard.press('Control+h');
  await expect(page.locator('[role=menu]:focus-within')).toBeAttached();
  await page.keyboard.press(' ');
  await until(page, { presses: 1 });
  await expect(page.getByRole('menu')).toHaveCount(0);

  await focus(page, '#dialog-trigger');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await focus(page, '#confirm');
  await page.keyboard.press('Control+h');
  await focused(page, '#confirm');
  await page.keyboard.press(' ');
  await until(page, { presses: 2 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await focus(page, '.cm-content');
  await typeSequence(page, ' hjkl e');
  await expect(editorText(page)).toContainText(' hjkl e');
  expect((await state(page)).commands).toBe(0);
});

test('a text field in normal mode starts the leader on Space, runs app shortcuts and pastes at the cursor', async ({
  page,
}) => {
  const input = page.locator('#input');

  await focus(page, '#input');
  await page.keyboard.type('ab');
  await page.keyboard.press('Escape');
  await expect(input).toHaveAttribute('data-vim', 'normal');
  await page.keyboard.press(' ');
  await until(page, { pending: true });
  await page.keyboard.press('Escape');
  await until(page, { pending: false });
  await expect(input).toHaveValue('ab');

  // A Ctrl chord the field has no use for runs the app's shortcut instead of being swallowed.
  await page.evaluate('window.setKeybindings({ "app.sidebar": ["Ctrl+g"] })');
  await page.keyboard.press('Control+g');
  await until(page, { commands: 1 });
  await focused(page, '#input');
  await page.evaluate('window.setKeybindings({})');

  // The selection draws the cursor's block, and a paste goes in before it rather than over it.
  await page.keyboard.press('0');
  await input.evaluate((element) => {
    const clipboardData = new DataTransfer();

    clipboardData.setData('text/plain', 'X');
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  });
  await expect(input).toHaveValue('Xab');
  await expect(input).toHaveAttribute('data-vim', 'normal');
  await page.keyboard.press('x');
  await expect(input).toHaveValue('ab');
});

test('a text field keeps its keys in a dialog and where Vim is turned off for it', async ({
  page,
}) => {
  await focus(page, '#dialog-trigger');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await focus(page, '#dialog-input');
  await page.keyboard.type('jj');
  await expect(page.locator('#dialog-input')).toHaveValue('jj');
  await expect(page.locator('#dialog-input')).not.toHaveAttribute('data-vim');
  // One Esc closes the dialog, with no normal mode to leave first.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await focus(page, '#plain-input');
  await page.keyboard.type('jj');
  await expect(page.locator('#plain-input')).toHaveValue('jj');
  await expect(page.locator('#plain-input')).not.toHaveAttribute('data-vim');
});

test('Ctrl pane keys follow visible layout, group sidebar lists and restore focus', async ({
  page,
}) => {
  await focus(page, '#side-three');
  await page.keyboard.press('Control+l');
  await focused(page, '#main-content');
  await page.keyboard.press('Control+l');
  await focused(page, '#upper-button');
  await page.keyboard.press('Control+j');
  await focused(page, '#lower-button');
  await page.keyboard.press('Control+k');
  await focused(page, '#upper-button');
  await page.keyboard.press('Control+w');
  await page.keyboard.press('h');
  await focused(page, '#main-content');
  await page.keyboard.press('Control+h');
  await focused(page, '#side-three');
  await page.keyboard.press('Control+h');
  await focused(page, '#side-three');
  await focus(page, '#input');
  await page.keyboard.press('Control+h');
  await focused(page, '#input');
});

test('an app shortcut on a pane chord runs instead of moving, as Ctrl+K searches off macOS', async ({
  page,
}) => {
  await page.evaluate('window.setKeybindings({ "app.sidebar": ["Ctrl+k"] })');
  await focus(page, '#lower-button');
  await page.keyboard.press('Control+k');
  await until(page, { commands: 1 });
  await focused(page, '#lower-button');
  await page.evaluate('window.setKeybindings({})');
  await page.keyboard.press('Control+k');
  await focused(page, '#upper-button');
  expect((await state(page)).commands).toBe(1);
});

test('an inline listbox keeps pane keys while Space still selects its options', async ({
  page,
}) => {
  await focus(page, '[role=option]');
  await page.keyboard.press(' ');
  await expect(page.locator('[role=option]:focus')).toHaveAttribute('aria-selected', 'true');
  expect((await state(page)).pending).toBe(false);
  await page.keyboard.press('Control+l');
  await focused(page, '#upper-button');
  await page.keyboard.press('Control+h');
  await expect(page.getByRole('option', { name: 'First choice' })).toBeFocused();
});

test('nested details panes are reachable on a long page that scrolls the document', async ({
  page,
}) => {
  // Like a pull request page: main-content runs far past the screen and its aside stays in view.
  await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>('#main-content');
    const details = document.querySelector<HTMLElement>('#upper');
    const lower = document.querySelector<HTMLElement>('#lower');

    if (!main || !details || !lower) throw new Error('The fixture lost its panes.');

    main.style.gridColumn = '2 / 4';
    main.style.height = '4000px';
    main.style.overflowY = 'visible';
    main.append(details);

    const right = main.getBoundingClientRect().right;

    details.style.cssText = `position:fixed;top:100px;width:180px;height:500px;left:${right - 180}px`;
    lower.hidden = true;
  });

  const scrolled = async () => {
    await page.evaluate(() => window.scrollTo(0, 200));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(200);
  };

  await focus(page, '#action');
  await scrolled();
  await page.keyboard.press('Control+k');
  await focused(page, '#action');
  await page.keyboard.press('Control+l');
  await focused(page, '#upper-button');
  await scrolled();
  await page.keyboard.press('Control+h');
  await focused(page, '#action');
});

test('a self-scrolling region elsewhere does not take the active page’s motions', async ({
  page,
}) => {
  await page.locator('#upper').evaluate((upper) => upper.setAttribute('data-vim-scroll', ''));
  await focus(page, '#action');
  await page.keyboard.press('j');
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(0);
  await page.locator('#upper').evaluate((upper) => upper.removeAttribute('data-vim-scroll'));
  await focus(page, '#upper-button');

  const held = await scrollTop(page);

  await typeSequence(page, 'jkGgg');
  expect(await scrollTop(page)).toBe(held);
});

test('j scrolls a page body that is its own pane, but not from a side pane', async ({ page }) => {
  // A pull request's feed: a pane inside main-content, which scrolls.
  await page.locator('#feed').evaluate((feed) => {
    feed.dataset.vimPane = '';
  });
  await focus(page, '#feed-button');
  await page.locator('#main-content').evaluate((main) => {
    main.scrollTop = 0;
  });
  await page.keyboard.press('j');
  await expect.poll(() => scrollTop(page)).toBe(48);
  await typeSequence(page, 'gg');
  await expect.poll(() => scrollTop(page)).toBe(0);

  // Chat details: an aside inside main-content keeps the page still.
  await page.evaluate(() => {
    const upper = document.querySelector('#upper');

    if (upper) document.querySelector('#main-content')?.append(upper);
  });
  await focus(page, '#upper-button');

  const held = await scrollTop(page);

  await typeSequence(page, 'jG');
  expect(await scrollTop(page)).toBe(held);

  // Settings: the page is a pane, with no main-content around it, and the document scrolls.
  await page.locator('#main-content').evaluate((main) => {
    main.removeAttribute('id');
    main.style.height = '4000px';
    main.style.overflowY = 'visible';
  });
  await page.locator('#feed-button').evaluate((button) => button.focus({ preventScroll: true }));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.keyboard.press('j');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(48);
  await page.keyboard.press('G');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
});

test('motions step through the active pane’s rows and widgets and reset across focus changes', async ({
  page,
}) => {
  await focus(page, '#side-heading');

  for (const row of ['#side-one', '#side-two', '#side-three', '#other-row', '#other-row']) {
    await page.keyboard.press('j');
    await focused(page, row);
  }

  await page.keyboard.press('k');
  await focused(page, '#side-three');
  await page.keyboard.press('k');
  await focused(page, '#side-two');
  await typeSequence(page, 'gg');
  await focused(page, '#side-one');
  await page.keyboard.press('5');
  await focus(page, '#side-two');
  await page.keyboard.press('k');
  await focused(page, '#side-one');

  await focus(page, '[role=tab]');
  await page.keyboard.press('l');
  await expect(page.getByRole('tab', { name: 'Second tab' })).toBeFocused();
  await page.keyboard.press('h');
  await expect(page.getByRole('tab', { name: 'First tab' })).toBeFocused();

  await focus(page, '#action');
  await page.keyboard.press(' ');
  await until(page, { pending: true });
  await focus(page, '#side-one');
  await page.keyboard.press('e');
  expect((await state(page)).commands).toBe(0);
  await page.keyboard.press(' ');
  await page.evaluate('window.setKeybindings({})');
  await page.keyboard.press('e');
  expect((await state(page)).commands).toBe(0);
});

test('mobile width disables Vim without changing the saved preference or ordinary shortcuts', async ({
  page,
}) => {
  await focus(page, '.cm-content');
  await page.keyboard.press('Escape');
  await expect(page.locator('.markdown-editor')).toHaveAttribute('data-vim', 'normal');
  await focus(page, '#action');
  await page.keyboard.press(' ');
  await until(page, { pending: true });

  for (const width of [760, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await until(page, { enabled: false, saved: true, pending: false });
    expect(await savedPreference(page)).toBe(true);
    await focus(page, '#side-one');
    await page.keyboard.press('j');
    await page.keyboard.press('Control+l');
    await focused(page, '#side-one');
    await focus(page, '.cm-content');
    await typeSequence(page, 'hjkl ');
    await expect(editorText(page)).toContainText('hjkl ');
    await expect(page.locator('.markdown-editor')).not.toHaveAttribute('data-vim');
  }

  await focus(page, '#action');
  await page.keyboard.press(' ');
  await until(page, { presses: 1 });
  await page.keyboard.press('ControlOrMeta+e');
  await until(page, { commands: 1 });

  await page.setViewportSize({ width: 761, height: 900 });
  await until(page, { enabled: true, saved: true });
  expect(await savedPreference(page)).toBe(true);
  await focus(page, '#action');
  await page.keyboard.press('e');
  expect((await state(page)).commands).toBe(1);
  await typeSequence(page, ' e');
  await until(page, { commands: 2 });
  await focus(page, '#side-one');
  await page.keyboard.press('j');
  await focused(page, '#side-two');
  await expect.poll(() => editorInserting(page)).toBe(true);

  await page.evaluate('window.setVimMode(false)');
  await until(page, { enabled: false, saved: false });

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await until(page, { enabled: false, saved: false });
    expect(await savedPreference(page)).toBe(false);
  }
});

test('a controls pane cannot take keys or controls from a nested pane', async ({ page }) => {
  await page
    .locator('#main-content')
    .evaluate((main) =>
      main.insertAdjacentHTML(
        'beforeend',
        '<header data-vim-pane data-vim-controls><button id="outer-control">Outer</button><section data-vim-pane><button id="inner-control">Inner</button></section></header>',
      ),
    );
  await focus(page, '#outer-control');
  await page.keyboard.press('G');
  await focused(page, '#outer-control');
  await focus(page, '#inner-control');
  await page.keyboard.press('h');
  await focused(page, '#inner-control');
});

const selectedTabs = (page: Page) =>
  page.locator('[role=tab][aria-selected=true]').allTextContents();

test('L in a Vim box’s normal mode stays Vim’s instead of picking a tab', async ({ page }) => {
  const before = await selectedTabs(page);

  await focus(page, '.cm-content');
  await page.keyboard.press('Escape');
  await expect.poll(() => editorInserting(page)).toBe(false);
  await page.keyboard.press('Shift+L');
  // Keys go in order, so once the pane key lands, L has had its turn.
  await page.keyboard.press('Control+l');
  await focused(page, '#upper-button');
  expect(await selectedTabs(page)).toEqual(before);
});

test('a screen that takes every key, like a device’s, still lets the pane keys out', async ({
  page,
}) => {
  await page.locator('#upper').evaluate((upper) => {
    const screen = document.createElement('canvas');
    const typed: string[] = [];

    screen.id = 'screen';
    screen.tabIndex = 0;
    screen.setAttribute('data-vim-scope', '');
    Object.assign(window, { typed });
    screen.addEventListener('keydown', (event) => typed.push(event.key));
    upper.append(screen);
    screen.focus();
  });

  for (const key of [' ', 'e', 'Shift+H', 'Shift+L', 'i', 'j']) await page.keyboard.press(key);

  // Real keys, Shift's own press and all.
  expect(await page.evaluate('window.typed')).toEqual([
    ' ',
    'e',
    'Shift',
    'H',
    'Shift',
    'L',
    'i',
    'j',
  ]);
  expect((await state(page)).commands).toBe(0);
  await page.keyboard.press('Control+j');
  await focused(page, '#lower-button');
});
