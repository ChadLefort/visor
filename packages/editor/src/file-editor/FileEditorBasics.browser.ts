// In a real browser: it drives CodeMirror's Vim, surround and tag editing with trusted key presses.
import type { Page } from '@playwright/test';
import { typeSequence } from '@visor/testing/browser.fixture';

import { expect, line, status, test, whichKey } from './file-editor-page.fixture';

type Opened = { path?: string; text?: string; vim?: 'off' };

// The page's address for a file, and for Vim off.
const opening = ({ path, text, vim }: Opened = {}) =>
  `?${new URLSearchParams({
    ...(path ? { path } : {}),
    ...(text === undefined ? {} : { text }),
    ...(vim ? { vim } : {}),
  })}`;

const LONG = Array.from({ length: 200 }, (_, index) => `line ${index + 1}`).join('\n');
const NOTES = { path: 'notes.txt', text: 'alpha alphabet delta\n' };
const WORDS = { text: 'one two three\nfour five six\n' };
const PAGE = { path: 'src/page.html', text: '<div>\n  hello\n</div>\n' };
const JSX_FILE = { path: 'src/App.tsx', text: 'const a = <Box>\n  hi\n</Box>;\n' };

const lines = (page: Page) => page.locator('.cm-line');

// A language loads after the file opens, and with it what its comments look like.
const languageLoaded = (page: Page) =>
  expect(page.locator('.cm-content[data-language]')).toBeAttached();

const suggestions = (page: Page) => page.locator('.pi-completions li');

const mapped = (page: Page, ...vimMappings: object[]) =>
  page.evaluate(`window.setKeybindings(${JSON.stringify({ vimMappings })})`);

test('brackets and quotes close themselves, and typing the closer steps over it', async ({
  page,
  openEditor,
}) => {
  await openEditor({ search: opening() });
  await page.keyboard.type('Ofoo(');
  await expect(line(page, 0)).toHaveText('foo()');
  await page.keyboard.type('"');
  await expect(line(page, 0)).toHaveText('foo("")');
  await page.keyboard.type('a"b)');
  await expect(line(page, 0)).toHaveText('foo("a"b)');
  await page.keyboard.press('Escape');
});

test('Backspace takes a pair in insert mode, and only moves in normal mode', async ({
  page,
  openEditor,
}) => {
  await openEditor({ search: opening() });
  await page.keyboard.type('O(');
  await expect(line(page, 0)).toHaveText('()');
  await page.keyboard.press('Backspace');
  await expect(line(page, 0)).toHaveText('');
  await page.keyboard.type('(');
  await expect(line(page, 0)).toHaveText('()');
  await page.keyboard.press('Escape');
  await page.keyboard.type('l');
  await expect(status(page)).toContainText('Ln 1, Col 2');
  await page.keyboard.press('Backspace');
  await expect(status(page)).toContainText('Ln 1, Col 1');
  await expect(line(page, 0)).toHaveText('()');
});

test('one u undoes an insert with brackets in it, whatever came in between', async ({
  page,
  openEditor,
}) => {
  await openEditor({ search: opening() });
  await page.keyboard.type('Ofoo(a');
  await page.keyboard.press('Enter');
  await page.keyboard.type('b) + [c]');
  await page.keyboard.press('Escape');
  await expect(line(page, 1)).toHaveText(/b\) \+ \[c\]$/);
  await expect(line(page, 0)).toHaveText('foo(a');

  await page.keyboard.type('u');
  await expect(line(page, 0)).toHaveText('const first = 1;');
  await expect(line(page, 1)).toHaveText('const second = 2;');
});

test('Enter opens up a pair onto its own lines', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await languageLoaded(page);
  await page.keyboard.type('Oif (a) {');
  await page.keyboard.press('Enter');
  await page.keyboard.type('b;');
  await page.keyboard.press('Escape');
  expect((await lines(page).allTextContents()).slice(0, 3)).toEqual(['if (a) {', '  b;', '}']);
});

test('. types a closed pair again, with what was typed inside it', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await page.keyboard.type('Ofoo(bar');
  await page.keyboard.press('Escape');
  await expect(line(page, 0)).toHaveText('foo(bar)');
  await page.keyboard.type('j.');
  await expect(line(page, 1)).toHaveText('foo(bar)');
});

test('replace mode just replaces', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await page.keyboard.type('R(');
  await expect(line(page, 0)).toHaveText('(onst first = 1;');
  await page.keyboard.press('Escape');
});

test('gcc toggles this line, and u undoes it', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await languageLoaded(page);
  await typeSequence(page, 'jgcc');
  await expect(line(page, 1)).toHaveText('// const second = 2;');
  await expect(line(page, 0)).toHaveText('const first = 1;');
  await typeSequence(page, 'gcc');
  await expect(line(page, 1)).toHaveText('const second = 2;');
  await typeSequence(page, 'gcc');
  await expect(line(page, 1)).toHaveText('// const second = 2;');
  await typeSequence(page, 'uu');
  await expect(line(page, 1)).toHaveText('// const second = 2;');
});

test('gc takes a motion or a text object, and . repeats it', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await languageLoaded(page);
  await typeSequence(page, 'gcj');
  await expect(line(page, 1)).toHaveText('// const second = 2;');
  await expect(line(page, 0)).toHaveText('// const first = 1;');
  await expect(line(page, 2)).toHaveText('const third = 3;');

  await page.keyboard.type('jj.');
  await expect(line(page, 2)).toHaveText('// const third = 3;');

  await page.keyboard.type('u');
  await expect(line(page, 2)).toHaveText('const third = 3;');
  await typeSequence(page, 'gcag');
  await expect(line(page, 2)).toHaveText('// const third = 3;');
  await expect(line(page, 0)).toHaveText('// // const first = 1;');
});

test('gcc leaves the cursor on a line it just made shorter', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await languageLoaded(page);
  await page.keyboard.type('gcc$');
  await expect(line(page, 0)).toHaveText('// const first = 1;');
  await expect(status(page)).toContainText('Col 19');
  await typeSequence(page, 'gcc');
  await expect(line(page, 0)).toHaveText('const first = 1;');
  await expect(status(page)).toContainText('Col 16');
});

test('gc in visual mode comments what’s selected, then leaves it', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await languageLoaded(page);
  await typeSequence(page, 'Vjgc');
  await expect(line(page, 1)).toHaveText('// const second = 2;');
  await expect(lines(page)).toHaveText([
    '// const first = 1;',
    '// const second = 2;',
    'const third = 3;',
    '',
  ]);
  await expect(status(page)).toContainText('NORMAL');
  await expect(status(page)).toContainText('Ln 1,');

  await typeSequence(page, 'Vjgc');
  await expect(line(page, 1)).toHaveText('const second = 2;');
  await typeSequence(page, 'jvjgc');
  await expect(line(page, 2)).toHaveText('// const third = 3;');
  expect((await lines(page).allTextContents()).slice(0, 2)).toEqual([
    'const first = 1;',
    '// const second = 2;',
  ]);
});

test('gc uses block comments where a language has no other kind', async ({ page, openEditor }) => {
  await openEditor({ search: opening({ path: 'src/app.css', text: 'a {\n  color: red;\n}\n' }) });
  await languageLoaded(page);
  await typeSequence(page, 'jgcc');
  await expect(line(page, 1)).toHaveText('  /* color: red; */');
  await typeSequence(page, 'gcc');
  await expect(line(page, 1)).toHaveText('  color: red;');
});

test('without Vim, the platform comment keys toggle a comment', async ({ page, openEditor }) => {
  await openEditor({ search: opening({ vim: 'off' }) });
  await languageLoaded(page);
  await page.keyboard.press('Control+/');
  await expect(line(page, 0)).toHaveText('// const first = 1;');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+/' : 'Control+/');
  await expect(line(page, 0)).toHaveText('const first = 1;');
});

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

  // The selection follows, so the next thing it does is still to those lines.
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

// How far the cursor's line is from the top and the bottom of the scroller.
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

// Keeps each run of yank highlights as it shows, for the test to read after it's gone.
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

test('which-key offers gc and what can follow it', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await page.keyboard.type('g');
  await expect(whichKey(page).getByText('c', { exact: true })).toBeVisible();
  await page.keyboard.type('c');
  await expect(whichKey(page)).toHaveText(['c', 'a', 'i']);
  await page.keyboard.press('Escape');
});

test('ys adds around a motion, as one u, and . does it again', async ({ page, openEditor }) => {
  await openEditor({ search: opening(WORDS) });
  await page.keyboard.type('ysiw)');
  await expect(line(page, 0)).toHaveText('(one) two three');
  await page.keyboard.type('W.');
  await expect(line(page, 0)).toHaveText('(one) (two) three');
  await typeSequence(page, 'uu');
  await expect(line(page, 0)).toHaveText('one two three');
});

test('an opening bracket pads, and yss takes the line', async ({ page, openEditor }) => {
  await openEditor({ search: opening(WORDS) });
  await page.keyboard.type('ysiw[');
  await expect(line(page, 0)).toHaveText('[ one ] two three');
  await page.keyboard.type('u');
  await expect(line(page, 0)).toHaveText('one two three');
  await page.keyboard.type('yss"');
  await expect(line(page, 0)).toHaveText('"one two three"');
  await page.keyboard.type('u');
  await page.keyboard.type('j');
  await typeSequence(page, 'ys');
  await page.keyboard.press('Escape');
  await page.keyboard.type('x');
  await expect(line(page, 1)).toHaveText('our five six');
});

test('ds and cs work on what’s around the cursor', async ({ page, openEditor }) => {
  await openEditor({ search: opening(WORDS) });
  await page.keyboard.type('ysiw"');
  await page.keyboard.type('cs"\'');
  await expect(line(page, 0)).toHaveText("'one' two three");
  await page.keyboard.type("ds'");
  await expect(line(page, 0)).toHaveText('one two three');
  // One step each, back through the three of them.
  await page.keyboard.type('u');
  await expect(line(page, 0)).toHaveText("'one' two three");
  await typeSequence(page, 'uu');
  await expect(line(page, 0)).toHaveText('one two three');

  await page.keyboard.type('ds(');
  await expect(status(page)).toContainText('No ( around here');
  await expect(line(page, 0)).toHaveText('one two three');
});

test('. repeats ds and cs without asking again', async ({ page, openEditor }) => {
  await openEditor({ search: opening({ text: '"a" "b" "c" "d"\n' }) });
  await page.keyboard.type('ds"');
  await expect(line(page, 0)).toHaveText('a "b" "c" "d"');
  await page.keyboard.type('w.');
  await expect(line(page, 0)).toHaveText('a b "c" "d"');
  await page.keyboard.type('wcs")');
  await expect(line(page, 0)).toHaveText('a b (c) "d"');
  await page.keyboard.type('w.');
  await expect(line(page, 0)).toHaveText('a b (c) (d)');
});

test('an opening bracket’s ds takes its padding too', async ({ page, openEditor }) => {
  await openEditor({ search: opening({ text: 'a( b )\n' }) });
  await page.keyboard.type('fbds(');
  await expect(line(page, 0)).toHaveText('ab');
});

test('S surrounds what’s selected', async ({ page, openEditor }) => {
  await openEditor({ search: opening(WORDS) });
  await page.keyboard.type('wviwS}');
  await expect(line(page, 0)).toHaveText('one {two} three');
  await page.keyboard.type('u');
  await expect(line(page, 0)).toHaveText('one two three');
});

test('S on whole lines, and . on the next', async ({ page, openEditor }) => {
  await openEditor({ search: opening(WORDS) });
  await page.keyboard.type('VS)');
  await expect(line(page, 0)).toHaveText('(one two three)');
  await page.keyboard.type('j.');
  await expect(line(page, 1)).toHaveText('(four five six)');
});

test('tags: add, change, keep attributes with Enter, and delete', async ({ page, openEditor }) => {
  await openEditor({
    search: opening({ text: '<div class="a">hi</div>\nword\n', path: 'src/page.html' }),
  });
  await page.keyboard.type('fhcst<p>');
  await expect(line(page, 0)).toHaveText('<p>hi</p>');
  await page.keyboard.type('u');
  await expect(line(page, 0)).toHaveText('<div class="a">hi</div>');

  await page.keyboard.type('fhcst<span');
  await page.keyboard.press('Enter');
  await expect(line(page, 0)).toHaveText('<span class="a">hi</span>');
  await typeSequence(page, 'fhdst');
  await expect(line(page, 0)).toHaveText('hi');

  await page.keyboard.type('jysiw<em class="x">');
  await expect(line(page, 1)).toHaveText('<em class="x">word</em>');
  await page.keyboard.type('u');
  await page.keyboard.type('ysiwtb>');
  await expect(line(page, 1)).toHaveText('<b>word</b>');
});

test("plain s, S, d, c and y keep Vim's meaning beside surround", async ({ page, openEditor }) => {
  await openEditor({ search: opening(WORDS) });
  await page.keyboard.type('sX');
  await page.keyboard.press('Escape');
  await expect(line(page, 0)).toHaveText('Xne two three');
  await page.keyboard.type('Syy');
  await page.keyboard.press('Escape');
  await expect(line(page, 0)).toHaveText('yy');
  await typeSequence(page, 'yyp');
  await expect(line(page, 1)).toHaveText('yy');
  await page.keyboard.type('ddcwZ');
  await page.keyboard.press('Escape');
  await expect(line(page, 1)).toHaveText('Z five six');
});

test('surround leaves a read-only file alone', async ({ page, openEditor }) => {
  await page.clock.install();
  await openEditor({ search: opening(WORDS) });
  await page.evaluate('window.makeReadOnly()');

  const before = await lines(page).allTextContents();

  await page.keyboard.type('ysiw)');
  await page.keyboard.type('yss"');
  await page.keyboard.type('viwS)');
  await page.keyboard.type('ds(');
  await page.clock.runFor(100);
  expect(await lines(page).allTextContents()).toEqual(before);
});

test('which-key walks through surround', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await page.keyboard.type('d');
  await expect(whichKey(page)).toHaveText(['s', 'a', 'i']);
  await page.keyboard.type('s');
  await expect(whichKey(page).getByText('t', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await typeSequence(page, 'ys');
  await expect(whichKey(page)).toHaveText(['s', 'a', 'i']);
  await typeSequence(page, 'iw');
  await expect(whichKey(page).getByText('t', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(whichKey(page)).toHaveCount(0);
});

test('renaming a tag renames its partner, as one undo', async ({ page, openEditor }) => {
  await openEditor({ search: opening(PAGE) });
  await languageLoaded(page);
  await page.keyboard.type('lciwsection');
  await expect(line(page, 0)).toHaveText('<section>');
  await expect(line(page, 2)).toHaveText('</section>');
  await page.keyboard.press('Escape');
  await page.keyboard.type('u');
  expect(await lines(page).allTextContents()).toEqual(['<div>', '  hello', '</div>', '']);
});

test('from the closing tag too, by typing', async ({ page, openEditor }) => {
  await openEditor({ search: opening(PAGE) });
  await languageLoaded(page);
  await page.keyboard.type('jjf/lea');
  await page.keyboard.type('ider');
  await expect(line(page, 2)).toHaveText('</divider>');
  await expect(line(page, 0)).toHaveText('<divider>');
  await page.keyboard.press('Backspace');
  await expect(line(page, 0)).toHaveText('<divide>');
  await expect(line(page, 2)).toHaveText('</divide>');
  await page.keyboard.press('Escape');
});

test('. repeats a tag rename once', async ({ page, openEditor }) => {
  await openEditor({ search: opening(PAGE) });
  await languageLoaded(page);
  await page.keyboard.type('lciwp');
  await page.keyboard.press('Escape');
  await expect(line(page, 0)).toHaveText('<p>');
  await expect(line(page, 2)).toHaveText('</p>');
  await page.keyboard.type('jw.');
  await expect(line(page, 1)).toHaveText('  p');
  await expect(line(page, 0)).toHaveText('<p>');
});

test('a space ends the name, so attributes don’t reach the closing tag', async ({
  page,
  openEditor,
}) => {
  await openEditor({ search: opening(PAGE) });
  await languageLoaded(page);
  await page.keyboard.type('lea id');
  await expect(line(page, 0)).toHaveText('<div id>');
  await expect(line(page, 2)).toHaveText('</div>');
  await page.keyboard.press('Escape');
});

test('JSX tags rename too', async ({ page, openEditor }) => {
  await openEditor({ search: opening(JSX_FILE) });
  await languageLoaded(page);
  await page.keyboard.type('fBciwCard');
  await expect(line(page, 0)).toHaveText('const a = <Card>');
  await expect(line(page, 2)).toHaveText('</Card>;');
  await page.keyboard.press('Escape');
});

test('a new tag closes itself, as one undo', async ({ page, openEditor }) => {
  await openEditor({ search: opening(PAGE) });
  await languageLoaded(page);
  await page.keyboard.type('jOx<span>');
  await expect(line(page, 1)).toHaveText('  x<span></span>');
  await page.keyboard.type('y');
  await expect(line(page, 1)).toHaveText('  x<span>y</span>');
  await page.keyboard.press('Escape');
  await page.keyboard.type('u');
  await expect(line(page, 1)).toHaveText('  hello');
});

test('without Vim too, where each is still one step to undo', async ({ page, openEditor }) => {
  await openEditor({ search: opening({ ...JSX_FILE, vim: 'off' }) });
  await languageLoaded(page);
  await page.locator('.cm-content').focus();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(line(page, 2)).toHaveText('</B>;');
  await expect(line(page, 0)).toHaveText('const a = <B>');
  await page.keyboard.press('Meta+z');
  await page.keyboard.press('Control+z');
  await expect(line(page, 0)).toHaveText('const a = <Box>');
  await expect(line(page, 2)).toHaveText('</Box>;');
  await page.keyboard.type('x');
});

test('a read-only file’s tags stay as they are', async ({ page, openEditor }) => {
  await page.clock.install();
  await openEditor({ search: opening(PAGE) });
  await languageLoaded(page);
  await page.evaluate('window.makeReadOnly()');

  const before = await lines(page).allTextContents();

  await page.keyboard.type('lciwp');
  await page.clock.runFor(100);
  expect(await lines(page).allTextContents()).toEqual(before);
});

test('a mapping works at once in the open editor, and goes when removed', async ({
  page,
  openEditor,
}) => {
  await openEditor({ search: opening(WORDS) });
  await mapped(
    page,
    { mode: 'normal', from: 'Y', to: 'y$' },
    { mode: 'insert', from: 'kj', to: '<Esc>' },
  );
  await page.keyboard.type('wYP');
  await expect(line(page, 0)).toHaveText('one two threetwo three');
  await page.keyboard.type('u');
  await page.keyboard.type('Ihikj');
  await page.keyboard.type('x');
  await expect(line(page, 0)).toHaveText('hone two three');

  await mapped(page);
  await page.keyboard.type('Ihikj');
  await expect(line(page, 0)).toHaveText('hikjhone two three');
});

test('a mapping can reach surround and ex commands', async ({ page, openEditor }) => {
  await openEditor({ search: opening(WORDS) });
  await mapped(page, { mode: 'normal', from: 'Q', to: 'ysiw)' });
  await page.keyboard.type('Q');
  await expect(line(page, 0)).toHaveText('(one) two three');
});

test('one that can’t parse is left out, and the rest still work', async ({ page, openEditor }) => {
  await openEditor({ search: opening(WORDS) });
  await mapped(
    page,
    { mode: 'normal', from: 'Q', to: '<Nope>' },
    { mode: 'normal', from: 'Z', to: 'x' },
  );
  await page.keyboard.type('Q');
  await page.keyboard.type('Z');
  await expect(line(page, 0)).toHaveText('ne two three');
});
