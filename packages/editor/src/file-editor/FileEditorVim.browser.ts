// In a real browser: it drives CodeMirror's Vim with trusted keys, and measures the prompt's box.
import type { Page } from '@playwright/test';
import { typeSequence } from '@visor/testing/browser.fixture';

import { command, expect, line, status, test, whichKey } from './file-editor-page.fixture';

// Vim's search or command box, with what it looks like and where it sits.
const promptBox = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('[data-vim-prompt]');
    const editor = document.querySelector('.cm-editor');
    const input = box?.querySelector('input');
    const icon = box?.querySelector('.file-editor-prompt-icons');

    if (!box || !editor || !input || !icon) return null;

    const { top, height } = box.getBoundingClientRect();
    const around = editor.getBoundingClientRect();

    return {
      kind: box.dataset.vimPrompt,
      hint: input.placeholder,
      nearTop: top + height < around.top + around.height / 2,
      iconColor: getComputedStyle(icon).color,
      borderColor: getComputedStyle(box).borderTopColor,
      text: box.textContent,
      focused: document.activeElement === input,
    };
  });

const conflictButtons = (page: Page) => page.locator('.file-editor-conflict button');

test('one u undoes a whole change, however long the typing took', async ({ page, openEditor }) => {
  // The page's clock, so the pause in typing takes no time.
  await page.clock.install();
  await openEditor();
  await typeSequence(page, 'jwcw');
  await page.keyboard.type('AAA');
  await page.clock.runFor(700);
  await page.keyboard.type('BBB');
  await page.keyboard.press('Escape');
  await expect(line(page, 1)).toHaveText('const AAABBB = 2;');
  await expect(status(page)).toContainText('Unsaved');

  await page.keyboard.type('u');
  await expect(line(page, 1)).toHaveText('const second = 2;');
  await expect(status(page)).not.toContainText('Unsaved');
});

test('a command and a later insert stay two steps to undo', async ({ page, openEditor }) => {
  await page.clock.install();
  await openEditor();
  await typeSequence(page, 'wdw');
  await expect(line(page, 0)).toHaveText('const = 1;');
  await page.clock.runFor(200);
  await page.keyboard.type('iZZ');
  await page.keyboard.press('Escape');
  await expect(line(page, 0)).toHaveText('const ZZ= 1;');

  await page.keyboard.type('u');
  await expect(line(page, 0)).toHaveText('const = 1;');
  await page.keyboard.type('u');
  await expect(line(page, 0)).toHaveText('const first = 1;');
});

test(':w saves from the revision it opened, keeping the rest of the file', async ({
  page,
  openEditor,
}) => {
  const { saves } = await openEditor();

  await page.keyboard.type('Ohello');
  await page.keyboard.press('Escape');
  await command(page, ':w');

  await expect(status(page)).toContainText('Saved');
  expect(saves).toHaveLength(1);
  expect(saves[0]?.revision).toBe('r1');
  expect(saves[0]?.text).toBe('hello\nconst first = 1;\nconst second = 2;\nconst third = 3;\n');
  await expect(status(page)).not.toContainText('Unsaved');

  // The next save starts from what this one wrote, and moving on clears the note.
  await page.keyboard.type('j');
  await expect(status(page)).not.toContainText('Saved');
  await page.keyboard.type('Oagain');
  await page.keyboard.press('Escape');
  await command(page, ':w');
  await expect.poll(() => saves.length).toBe(2);
  expect(saves[1]?.revision).toBe('r2');
});

test('a file changed on disk asks first, and :w! overwrites it', async ({ page, openEditor }) => {
  const { saves, conflictNext } = await openEditor();

  conflictNext();
  await page.keyboard.type('Omine');
  await page.keyboard.press('Escape');
  await command(page, ':w');

  await expect(status(page)).toContainText('Changed on disk');
  await expect(status(page)).toContainText('Unsaved');
  await expect(conflictButtons(page)).toHaveText(['Overwrite', 'Reload', 'Compare']);

  await command(page, ':w!');
  await expect(status(page)).toContainText('Saved');
  expect(saves.at(-1)?.revision).toBeUndefined();
  await expect(status(page)).not.toContainText('Changed on disk');
});

test('shows the Vim mode, and yanks reach the system clipboard', async ({ page, openEditor }) => {
  await openEditor();
  await expect(status(page)).toContainText('NORMAL');
  await page.keyboard.type('i');
  await expect(status(page)).toContainText('INSERT');
  await page.keyboard.press('Escape');
  await expect(status(page)).toContainText('NORMAL');

  await page.evaluate(() => {
    const clipped: string[] = [];

    Object.assign(globalThis, { clipped });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => clipped.push(text) },
    });
  });
  await typeSequence(page, 'ggyy');
  await expect.poll(() => page.evaluate('globalThis.clipped[0]')).toBe('const first = 1;\n');
});

test('Reload takes what is on disk now, not what the page opened with', async ({
  page,
  openEditor,
}) => {
  const { conflictNext } = await openEditor();

  conflictNext();
  await page.keyboard.type('Omine');
  await page.keyboard.press('Escape');
  await command(page, ':w');
  await expect(status(page)).toContainText('Changed on disk');

  await conflictButtons(page).getByText('Reload', { exact: true }).click();
  await expect(line(page, 0)).toHaveText('from the disk;');
  await expect(status(page)).not.toContainText('Unsaved');
  await expect(status(page)).not.toContainText('Changed on disk');
});

test('search and commands float in a box that takes the mode’s color', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await page.keyboard.type('/');
  await expect.poll(() => promptBox(page)).not.toBeNull();

  const search = await promptBox(page);

  expect(search).toMatchObject({
    kind: 'search',
    hint: 'Search this file…',
    nearTop: true,
    text: 'Esc',
    focused: true,
  });
  expect(search?.borderColor).toBe(search?.iconColor);
  await expect(status(page)).toContainText('SEARCH');
  await page.keyboard.press('Escape');
  await expect.poll(() => promptBox(page)).toBeNull();
  await expect(status(page)).toContainText('NORMAL');

  await page.keyboard.type(':');
  await expect.poll(async () => (await promptBox(page))?.kind).toBe('command');

  const ex = await promptBox(page);

  expect(ex?.hint).toBe('Run a Vim command…');
  expect(ex?.borderColor).not.toBe(search?.borderColor);
  await expect(status(page)).toContainText('COMMAND');
  await page.keyboard.press('Escape');
  await expect.poll(() => promptBox(page)).toBeNull();
});

test('searching from the box still finds and moves to the match', async ({ page, openEditor }) => {
  await openEditor();
  await page.keyboard.type('/third');
  await expect.poll(async () => (await promptBox(page))?.kind).toBe('search');
  await page.keyboard.press('Enter');
  await expect(status(page)).toContainText('Ln 3, Col 7');
  expect(await promptBox(page)).toBeNull();
});

test('the editor sits on the same panel color as the Code view', async ({ page, openEditor }) => {
  await openEditor();
  expect(
    await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('div'));

      probe.style.background = 'var(--panel)';

      const panel = getComputedStyle(probe).backgroundColor;

      probe.remove();

      const background = (selector: string) => {
        const element = document.querySelector(selector);

        return element && getComputedStyle(element).backgroundColor;
      };

      return background('.cm-editor') === panel && background('.cm-gutters') === panel;
    }),
  ).toBe(true);
});

test('Esc in normal mode stays in the file', async ({ page, openEditor }) => {
  await openEditor();
  await page.evaluate(() =>
    document.body.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') Object.assign(globalThis, { escaped: true });
    }),
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(status(page)).toContainText('NORMAL');
  expect(await page.evaluate('Boolean(globalThis.escaped)')).toBe(false);
});

test('mini.ai objects work with the real operators, and repeat', async ({ page, openEditor }) => {
  await openEditor();
  await page.keyboard.type(`Osay("one", 'two', three)`);
  await page.keyboard.press('Escape');
  await page.keyboard.type('0');

  // From outside any quote it takes the next one, as mini.ai does.
  await typeSequence(page, 'daq');
  await expect(line(page, 0)).toHaveText(`say(, 'two', three)`);
  await page.keyboard.type('.');
  await expect(line(page, 0)).toHaveText('say(, , three)');
  await typeSequence(page, 'uu');
  await expect(line(page, 0)).toHaveText(`say("one", 'two', three)`);

  await typeSequence(page, '0fncibx');
  await page.keyboard.press('Escape');
  await expect(line(page, 0)).toHaveText('say(x)');
  await expect(status(page)).toContainText('NORMAL');
  await page.keyboard.type('u');
  await expect(line(page, 0)).toHaveText(`say("one", 'two', three)`);

  await page.keyboard.type('$');
  await typeSequence(page, 'daa');
  await expect(line(page, 0)).toHaveText(`say("one", 'two')`);
});

test('visual mode selects a mini.ai object, without running past it', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await page.keyboard.type('Oconst a = "hello";');
  await page.keyboard.press('Escape');
  await typeSequence(page, '0viqd');
  await expect(line(page, 0)).toHaveText('const a = "";');
});

test('function objects read the file’s syntax', async ({ page, openEditor }) => {
  await openEditor();
  await page.keyboard.type('Ofunction add(a) { return a + 1; }');
  await page.keyboard.press('Escape');
  // The language loads after the editor opens, and the tree comes with it.
  await expect(page.locator('.cm-content[data-language]')).toBeAttached();
  await typeSequence(page, '0frdif');
  await expect(line(page, 0)).toHaveText('function add(a) {  }');
  await page.keyboard.type('u');
  await expect(line(page, 0)).toHaveText('function add(a) { return a + 1; }');
  await typeSequence(page, 'daf');
  await expect(line(page, 0)).toHaveText('');
});

test('Ctrl+S saves without leaving the mode, and again after more typing', async ({
  page,
  openEditor,
}) => {
  const { saves } = await openEditor();

  await page.keyboard.type('Ohello');
  await page.keyboard.press('Control+s');
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]?.text.startsWith('hello\n')).toBe(true);
  await expect(status(page)).toContainText('INSERT');
  await expect(status(page)).toContainText('Saved');

  await page.keyboard.type('!');
  await expect(status(page)).toContainText('Unsaved');
  await page.keyboard.press('Control+s');
  await expect.poll(() => saves.length).toBe(2);
  expect(saves[1]?.text.startsWith('hello!\n')).toBe(true);
});

test('which-key offers what can finish a half-typed command', async ({ page, openEditor }) => {
  await openEditor();
  await page.keyboard.type('g');

  // A few of what g starts, whatever else joins them later.
  for (const key of ['d', 'c', 'g', 'u'])
    await expect(whichKey(page).getByText(key, { exact: true })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(whichKey(page)).toHaveCount(0);

  await page.keyboard.type(']');
  await expect(whichKey(page)).toHaveText(['d', 'h', 'r', 'b', 'B']);
  await page.keyboard.press('Escape');

  // After an operator, surround, around or inside, and then the objects.
  await page.keyboard.type('d');
  await expect(whichKey(page)).toHaveText(['s', 'a', 'i']);
  await page.keyboard.type('a');
  await expect(whichKey(page).getByText('q', { exact: true })).toBeVisible();
  await page.keyboard.type('g');
  await expect(whichKey(page)).toHaveCount(0);
  await expect(line(page, 0)).toHaveText('');

  // Visual mode's own text objects.
  await page.keyboard.type('u');
  await typeSequence(page, 'vi');
  await expect(whichKey(page).getByText('q', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('[d says so when there are no errors', async ({ page, openEditor }) => {
  await openEditor();
  await page.keyboard.type('[d');
  await expect(status(page)).toContainText('No errors here');
});

test('Ctrl-O and Ctrl-I walk back and forth through jumps', async ({ page, openEditor }) => {
  await openEditor();
  await page.keyboard.type('G');
  await expect(status(page)).toContainText('Ln 4,');
  await page.keyboard.press('Control+o');
  await expect(status(page)).toContainText('Ln 1,');
  await page.keyboard.press('Control+i');
  await expect(status(page)).toContainText('Ln 4,');
  await page.keyboard.press('Control+i');
  await expect(status(page)).toContainText('No later jump');
});

test('which-key goes away when the keys go somewhere else', async ({ page, openEditor }) => {
  await openEditor();
  await page.keyboard.type('g');
  await expect(whichKey(page).first()).toBeVisible();
  await page.locator('.cm-content').blur();
  await expect(whichKey(page)).toHaveCount(0);
});

test('a two-key operator shows the key for this line', async ({ page, openEditor }) => {
  await openEditor();
  await typeSequence(page, 'gs');
  await expect(whichKey(page)).toHaveText(['s', 'a', 'i']);
  await page.keyboard.press('Escape');
});

test(':wq saves', async ({ page, openEditor }) => {
  const { saves } = await openEditor();

  await command(page, 'x:wq');
  await expect.poll(() => saves.length).toBe(1);
});
