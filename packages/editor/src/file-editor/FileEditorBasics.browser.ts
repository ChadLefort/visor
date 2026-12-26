import type { Page } from '@playwright/test';
import { typeSequence } from '@visor/testing/browser/browser.fixture';

import { expect, line, lines, opening, status, test } from './file-editor-page.fixture';

const LONG = Array.from({ length: 200 }, (_, index) => `line ${index + 1}`).join('\n');
const NOTES = { path: 'notes.txt', text: 'alpha alphabet delta\n' };
const suggestions = (page: Page) => page.locator('.pi-completions li');

test('new lines indent as the file does', async ({ page, openEditor }) => {
  await openEditor({
    search: opening({ path: 'src/app.py', text: 'def a():\n    if b:\n        c()\n' }),
  });
  await page.keyboard.type('j>>');
  await expect(line(page, 1)).toHaveText('        if b:');
  await page.keyboard.type('<<');
  await expect(line(page, 1)).toHaveText('    if b:');
  await typeSequence(page, 'jA');
  await page.keyboard.press('Enter');
  await page.keyboard.type('d');
  await page.keyboard.press('Escape');
  await expect(line(page, 3)).toHaveText('        d');
  await expect(line(page, 2)).toHaveText('        c()');
});

test('a tabbed file indents with tabs, and shows them at its width', async ({
  page,
  openEditor,
}) => {
  await openEditor({ search: opening({ path: 'src/notes.txt', text: 'a\n\tb\n\tc\n' }) });
  await page.keyboard.type('>>');
  await expect(line(page, 0)).toHaveText('\ta');
  await expect(page.locator('.cm-content')).toHaveCSS('tab-size', '4');
});

test('a file changed on disk brings its own indents', async ({ page, openEditor }) => {
  await openEditor({ search: opening({ path: 'src/notes.txt', text: '' }) });
  await page.evaluate(`window.changeOnDisk('a\\n    b\\n    c\\n')`);
  await expect(line(page, 1)).toHaveText('    b');
  await page.keyboard.type('>>');
  await expect(line(page, 0)).toHaveText('    a');
});

test('Alt-j and Alt-k move a line, in normal mode', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await typeSequence(page, ['Alt+j']);
  await expect(line(page, 0)).toHaveText('const second = 2;');
  await expect(line(page, 1)).toHaveText('const first = 1;');
  await expect(status(page)).toContainText('Ln 2,');

  await typeSequence(page, ['Alt+k']);
  await expect(line(page, 0)).toHaveText('const first = 1;');

  await page.keyboard.type('2');
  await typeSequence(page, ['Alt+j']);
  expect((await lines(page).allTextContents()).slice(0, 3)).toEqual([
    'const second = 2;',
    'const third = 3;',
    'const first = 1;',
  ]);
  await page.keyboard.type('u');
  await expect(line(page, 0)).toHaveText('const first = 1;');
});

test('Alt-j at the end of the file, or a move up from the top, stays put', async ({
  page,
  openEditor,
}) => {
  await openEditor({ search: opening() });

  const before = await lines(page).allTextContents();

  await typeSequence(page, ['Alt+k']);
  expect(await lines(page).allTextContents()).toEqual(before);
  await page.keyboard.type('G');
  await typeSequence(page, ['Alt+j']);
  expect(await lines(page).allTextContents()).toEqual(before);
});

test('Alt-j and Alt-k keep a visual selection, and move it again', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await typeSequence(page, 'Vj');
  await typeSequence(page, ['Alt+j']);
  await expect(line(page, 0)).toHaveText('const third = 3;');
  expect((await lines(page).allTextContents()).slice(0, 3)).toEqual([
    'const third = 3;',
    'const first = 1;',
    'const second = 2;',
  ]);
  await expect(status(page)).toContainText('V-LINE');

  await typeSequence(page, ['Alt+k']);
  await expect(line(page, 0)).toHaveText('const first = 1;');
  await typeSequence(page, ['Alt+j']);
  await expect(line(page, 0)).toHaveText('const third = 3;');

  await page.keyboard.type('y');
  await expect(status(page)).toContainText('NORMAL');
  await page.keyboard.type('P');
  await expect(line(page, 3)).toHaveText('const first = 1;');
  expect((await lines(page).allTextContents()).slice(0, 5)).toEqual([
    'const third = 3;',
    'const first = 1;',
    'const second = 2;',
    'const first = 1;',
    'const second = 2;',
  ]);
});

test('Alt-j and Alt-k work while inserting, and . leaves the move out', async ({
  page,
  openEditor,
}) => {
  await openEditor({ search: opening() });
  await page.keyboard.type('iX');
  await typeSequence(page, ['Alt+j']);
  await expect(line(page, 1)).toHaveText('Xconst first = 1;');
  await expect(status(page)).toContainText('INSERT');
  await page.keyboard.type('Y');
  await expect(line(page, 1)).toHaveText('XYconst first = 1;');
  await page.keyboard.press('Escape');

  await page.keyboard.type('gg0.');
  await expect(line(page, 0)).toHaveText('XYconst second = 2;');
  await expect(line(page, 1)).toHaveText('XYconst first = 1;');
});

const cursorRoom = (page: Page) =>
  page.evaluate(() => {
    const scroller = document.querySelector('.cm-scroller')?.getBoundingClientRect();
    const active = document.querySelector('.cm-activeLine')?.getBoundingClientRect();

    if (!scroller || !active) return { above: -1, below: -1 };

    return { above: active.top - scroller.top, below: scroller.bottom - active.bottom };
  });

test('moving keeps four lines in view past the cursor, both ways', async ({ page, openEditor }) => {
  await openEditor({ search: opening({ text: LONG }) });

  const height = await page.locator('.cm-scroller').evaluate((scroller) => scroller.clientHeight);
  const screenful = Math.ceil(height / 23) + 10;

  // The last key's scroll lands on a later frame.
  await page.keyboard.type('j'.repeat(screenful));
  await expect.poll(async () => (await cursorRoom(page)).below).toBeGreaterThanOrEqual(4 * 23 - 1);
  expect((await cursorRoom(page)).below).toBeLessThan(5 * 23);

  await page.keyboard.type('k'.repeat(Math.ceil(height / 23)));
  await expect.poll(async () => (await cursorRoom(page)).above).toBeGreaterThanOrEqual(4 * 23 - 1);
  expect((await cursorRoom(page)).above).toBeLessThan(5 * 23);
});

const watchHighlights = (page: Page) =>
  page.evaluate(() => {
    const flashes: string[] = [];
    const content = document.querySelector('.cm-content');

    Object.assign(globalThis, { flashes });

    if (!content) return;

    new MutationObserver(() => {
      const found = [...document.querySelectorAll('.cm-yank-highlight')]
        .map((mark) => mark.textContent)
        .join('|');

      if (found && flashes.at(-1) !== found) flashes.push(found);
    }).observe(content, { childList: true, subtree: true, characterData: true });
  });

const flashes = (page: Page) => page.evaluate('globalThis.flashes');

const highlightGone = (page: Page) => expect(page.locator('.cm-yank-highlight')).toHaveCount(0);

test('a yank lights up what it took, then stops', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await watchHighlights(page);
  await typeSequence(page, 'yy');
  await expect.poll(() => flashes(page)).toEqual(['const first = 1;']);
  await highlightGone(page);

  await typeSequence(page, 'wyw');
  await expect.poll(() => flashes(page)).toEqual(['const first = 1;', 'first ']);
  await highlightGone(page);

  await typeSequence(page, 'viwy');
  await expect.poll(() => flashes(page)).toEqual(['const first = 1;', 'first ', 'first']);
  await highlightGone(page);
});

// Completions ignore Enter for a moment after they open, so the page's clock runs that out.
const COMPLETION_SETTLES_MS = 100;

test('Ctrl-N opens word suggestions while inserting, and a pick is one u', async ({
  page,
  openEditor,
}) => {
  await page.clock.install();
  await openEditor({ search: opening(NOTES) });
  await page.keyboard.type('Oal');
  await page.keyboard.press('Control+n');
  await expect(suggestions(page)).toHaveText(['alpha', 'alphabet']);
  await page.clock.runFor(COMPLETION_SETTLES_MS);
  await page.keyboard.press('Control+n');
  await page.keyboard.press('Enter');
  await expect(line(page, 0)).toHaveText('alphabet');
  await expect(suggestions(page)).toHaveCount(0);

  await page.keyboard.type(' more');
  await page.keyboard.press('Escape');
  await expect(line(page, 0)).toHaveText('alphabet more');
  await page.keyboard.type('u');
  await expect(line(page, 0)).toHaveText('alpha alphabet delta');
  await expect(line(page, 1)).toHaveText('');
});

test('Ctrl-Space opens them too, and they don’t open by themselves', async ({
  page,
  openEditor,
}) => {
  await page.clock.install();
  await openEditor({ search: opening(NOTES) });
  await page.keyboard.type('Ode');
  await expect(line(page, 0)).toHaveText('de');
  await page.clock.runFor(200);
  await expect(suggestions(page)).toHaveCount(0);
  await page.keyboard.press('Control+Space');
  await expect(suggestions(page)).toHaveText(['delta']);

  await page.keyboard.press('Escape');
  await expect(suggestions(page)).toHaveCount(0);
  await expect(status(page)).toContainText('NORMAL');

  // Not from normal mode, where Ctrl-N is Vim's and Ctrl-Space has nothing to type into.
  await page.keyboard.press('Control+Space');
  await page.clock.runFor(150);
  await expect(suggestions(page)).toHaveCount(0);
  await page.keyboard.press('Control+n');
  await page.clock.runFor(150);
  await expect(suggestions(page)).toHaveCount(0);
});

test('they work without Vim as well', async ({ page, openEditor }) => {
  await page.clock.install();
  await openEditor({ search: opening({ ...NOTES, vim: 'off' }) });
  await page.keyboard.type('de');
  await page.keyboard.press('Control+Space');
  await expect(suggestions(page).first()).toBeVisible();
  await page.clock.runFor(COMPLETION_SETTLES_MS);
  await page.keyboard.press('Enter');
  await expect(line(page, 0)).toHaveText('deltaalpha alphabet delta');
});

test('a file with a language server doesn’t get them', async ({ page, openEditor }) => {
  await page.clock.install();
  await openEditor({ search: opening() });
  await page.keyboard.type('Ocon');
  await page.keyboard.press('Control+n');
  await page.keyboard.press('Control+Space');
  await expect(line(page, 0)).toHaveText('con');
  await page.clock.runFor(200);
  await expect(suggestions(page)).toHaveCount(0);
});

test('a read-only file stays as it is, whatever the keys', async ({ page, openEditor }) => {
  await page.clock.install();
  await openEditor({ search: opening(NOTES) });
  await page.evaluate('window.makeReadOnly()');

  const before = await lines(page).allTextContents();

  await typeSequence(page, 'gcc');
  await typeSequence(page, ['Alt+j']);
  await typeSequence(page, ['Alt+k']);
  await page.keyboard.type('i(');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+n');
  await page.keyboard.press('Control+Space');
  await page.clock.runFor(150);
  expect(await lines(page).allTextContents()).toEqual(before);
  await expect(suggestions(page)).toHaveCount(0);
});

for (const vim of [true, false]) {
  test(`${vim ? 'with' : 'without'} Vim, a split window's pane takes its Back key from the editor`, async ({
    page,
    openEditor,
  }) => {
    const text = 'function first() {\n  return 1;\n}\n';
    const search = opening({ text, ...(vim ? {} : { vim: 'off' }) });

    await openEditor({ search: `${search}&split` });
    await page.keyboard.press('ControlOrMeta+Alt+BracketLeft');
    await expect.poll(() => page.evaluate('window.backs.length')).toBe(1);
    await expect(line(page, 1)).toHaveText('  return 1;');
  });
}
