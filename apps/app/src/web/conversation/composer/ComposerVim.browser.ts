import type { Page } from '@playwright/test';
import { expect, test, typeSequence } from '@visor/testing/browser.fixture';
import { z } from 'zod';

// Stays in a browser: it drives CodeMirror's Vim mode with trusted key presses, at desktop and
// phone widths.

const vimStateSchema = z.object({
  text: z.string(),
  cursor: z.number(),
  mode: z.string(),
  copied: z.string(),
});

const listSchema = z.array(z.string());

// Real key presses. `<C-d>` holds Ctrl. Runs of letters, digits and Space go as one sequence, so
// a busy machine never splits a mapping like jj or Space x.
const keys = async (page: Page, sequence: readonly string[]) => {
  let run = '';

  const flush = async () => {
    if (run) await typeSequence(page, run);

    run = '';
  };

  for (const name of sequence) {
    const ctrl = /^<C-(.)>$/.exec(name)?.[1];

    if (!ctrl && /^[a-z0-9 ]$/i.test(name)) {
      run += name;
      continue;
    }

    await flush();
    await page.keyboard.press(ctrl ? `Control+${ctrl}` : name);
  }

  await flush();
};

const split = (sequence: string) => [...sequence];

const state = async (page: Page) =>
  vimStateSchema.parse(await page.evaluate('window.composerVim.state()'));

// From `text` in normal mode with the cursor at `cursor`.
const run = async (page: Page, text: string, cursor: number, sequence: readonly string[]) => {
  await page.evaluate(`window.composerVim.set(${JSON.stringify(text)}, ${cursor})`);
  await keys(page, sequence);

  return state(page);
};

const body = async (page: Page, name: string) =>
  listSchema.parse(
    JSON.parse((await page.evaluate((key) => document.body.dataset[key], name)) ?? '[]'),
  );

const content = (page: Page) => page.locator('.composer .cm-content');

const ready = async (page: Page) =>
  expect.poll(() => page.evaluate('window.composerVim?.ready() ?? false')).toBe(true);

test.use({ viewport: { width: 1024, height: 800 } });

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./ComposerVim.fixture.tsx', import.meta.url), { styles: false });
  await ready(page);
  await content(page).focus();
});

const setKeybindings = (page: Page, keybindings: object) =>
  page.evaluate(`window.composerVim.setKeybindings(${JSON.stringify(keybindings)})`);

const resize = (page: Page, width: number) => page.setViewportSize({ width, height: 800 });

const slashVim = (page: Page) => page.locator('.slash-name').getByText('/vim', { exact: true });

test('mobile widths leave out /vim so it cannot change the saved desktop preference', async ({
  page,
}) => {
  await resize(page, 390);
  await expect(page.locator('.composer')).not.toHaveAttribute('data-vim');
  await page.keyboard.insertText('/');
  await expect(page.locator('.slash-menu')).toBeAttached();
  await expect(page.locator('.slash-name').first()).toBeAttached();
  await expect(slashVim(page)).toHaveCount(0);
  await resize(page, 1024);
  await expect(slashVim(page)).toHaveCount(1);
});

test('mobile sizing leaves plain input and restores desktop Vim without losing the draft', async ({
  page,
}) => {
  await keys(page, split('draft '));
  await resize(page, 390);
  await expect(page.locator('.composer')).not.toHaveAttribute('data-vim');
  await keys(page, split('jj'));
  await expect(page.locator('.cm-content')).toHaveText('draft jj');
  await expect(page.locator('.cm-content')).toBeFocused();
  await resize(page, 1024);
  await ready(page);
  expect(await state(page)).toMatchObject({ text: 'draft jj', mode: 'insert' });
});

test('cancelling restores the message and images alongside an existing draft', async ({ page }) => {
  await run(page, 'Unsent draft.', 0, []);
  await page.locator('[data-attach-image]').click();
  await page.locator('[data-cancel-message]').click();
  await expect
    .poll(async () => (await state(page)).text)
    .toBe('Unsent draft.\n\nRestored message.');

  await expect(page.locator('.cm-content')).toBeFocused();
  await page.locator('.send-button').click();
  await expect.poll(() => body(page, 'sent')).toEqual(['Unsent draft.\n\nRestored message.']);
  expect(JSON.parse((await body(page, 'sentImages'))[0] ?? 'null')).toHaveLength(2);
});

test('cancelling into an empty composer restores text without extra spacing', async ({ page }) => {
  await page.locator('[data-cancel-message]').click();
  await expect.poll(async () => (await state(page)).text).toBe('Restored message.');
});

test('a failed cancellation leaves the existing draft untouched', async ({ page }) => {
  await run(page, 'Keep this draft.', 0, []);
  await page.evaluate(() => {
    document.body.dataset.withdrawFails = 'true';
  });
  await page.locator('[data-cancel-message]').click();
  await expect(page.getByRole('alert')).toContainText('already read');

  expect((await state(page)).text).toBe('Keep this draft.');
});

test('motions move by words, line ends and lines, with counts', async ({ page }) => {
  const cursor = async (text: string, at: number, sequence: string) =>
    (await run(page, text, at, split(sequence))).cursor;

  expect(await cursor('one two three', 0, 'w')).toBe(4);
  expect(await cursor('one two three', 0, '2w')).toBe(8);
  expect(await cursor('one two three', 12, 'b')).toBe(8);
  expect(await cursor('one two three', 0, 'e')).toBe(2);
  expect(await cursor('one two three', 0, '$')).toBe(12);
  expect(await cursor('  indented', 9, '^')).toBe(2);
  expect(await cursor('abc\ndef\nghi', 1, 'j')).toBe(5);
  expect(await cursor('abc\ndef\nghi', 1, 'G')).toBe(8);
  expect(await cursor('abc\ndef\nghi', 9, 'gg')).toBe(0);
  expect(await cursor('call(a, b)', 0, 'fa')).toBe(1);
  expect(await cursor('call(a, b)', 0, 'fa;')).toBe(5);
  expect(await cursor('call(a, b)', 0, 't(')).toBe(3);

  // The column holds across a short line.
  expect(await cursor('abcdef\nx\nabcdef', 4, 'jj')).toBe(13);

  // Backspace goes back over the line before.
  expect((await run(page, 'ab\ncd', 3, ['Backspace'])).cursor).toBe(1);
});

test('operators delete, change and yank with motions and text objects', async ({ page }) => {
  const text = async (value: string, at: number, sequence: string) =>
    (await run(page, value, at, split(sequence))).text;

  expect(await text('one two three', 0, 'dw')).toBe('two three');
  expect(await text('one two three', 4, 'd$')).toBe('one ');
  expect(await text('a\nb\nc', 2, 'dd')).toBe('a\nc');
  expect(await text('a\nb\nc', 0, '2dd')).toBe('c');
  expect(await text('a\nb\nc', 4, 'dd')).toBe('a\nb');
  expect(await text('say "hello there" now', 7, 'di"')).toBe('say "" now');
  expect(await text('fn(a, b)', 4, 'da(')).toBe('fn');

  expect(await run(page, 'one two', 0, [...split('cwx'), 'Escape'])).toMatchObject({
    text: 'x two',
    mode: 'normal',
  });

  const changed = await run(page, 'one two', 0, split('ciw'));

  expect(changed.text).toBe(' two');
  expect(changed.mode).toBe('insert');

  expect(await text('ab', 0, 'ylp')).toBe('aab');
  expect(await text('one\ntwo', 0, 'yyp')).toBe('one\none\ntwo');
  expect(await text('one\ntwo', 4, 'ddP')).toBe('two\none');
  expect(await text('a\nb', 0, '>>')).toBe('  a\nb');
  expect(await text('a\n  b', 0, 'J')).toBe('a b');
});

test('commands enter insert mode in the right place, and edit characters', async ({ page }) => {
  const text = async (value: string, at: number, sequence: string) =>
    (await run(page, value, at, split(sequence))).text;

  expect(await run(page, 'abc', 1, split('a'))).toMatchObject({ cursor: 2, mode: 'insert' });
  expect(await run(page, 'abc', 1, split('A'))).toMatchObject({ cursor: 3, mode: 'insert' });
  expect(await run(page, '  abc', 4, split('I'))).toMatchObject({ cursor: 2, mode: 'insert' });
  expect(await run(page, 'abc\ndef', 1, split('o'))).toMatchObject({
    text: 'abc\n\ndef',
    cursor: 4,
  });
  expect(await run(page, 'abc', 2, ['i', 'Escape'])).toMatchObject({ cursor: 1, mode: 'normal' });

  expect(await text('abc', 1, 'rx')).toBe('axc');
  expect(await text('abc', 0, '2x')).toBe('c');
  expect(await text('abc', 0, '~~')).toBe('ABc');
  expect(await text('abc def', 2, 'D')).toBe('ab');
});

test('visual modes select and operate, and yanks reach the clipboard', async ({ page }) => {
  const text = async (value: string, at: number, sequence: string) =>
    (await run(page, value, at, split(sequence))).text;

  expect((await run(page, 'one two three', 4, split('vey'))).copied).toBe('two');
  expect(await text('one two three', 4, 'vwd')).toBe('one hree');
  expect(await text('a\nb\nc', 0, 'Vjd')).toBe('c');
  expect(await text('say "hi" now', 5, 'vi"d')).toBe('say "" now');
  expect(await text('abc', 0, 'vlU')).toBe('ABc');
  expect(await run(page, 'abc', 0, split('V'))).toMatchObject({ mode: 'visual-line' });
});

test('dot repeats the last change, and u and Ctrl-R undo and redo it', async ({ page }) => {
  const text = async (value: string, at: number, sequence: readonly string[]) =>
    (await run(page, value, at, sequence)).text;

  expect(await text('a b c d', 0, split('dw..'))).toBe('d');

  expect(await text('one\ntwo', 0, [...split('cwONE'), 'Escape', 'j', '0', '.'])).toBe('ONE\nONE');

  expect(await text('one two', 0, split('dwu'))).toBe('one two');
  expect(await text('one two', 0, [...split('dwu'), '<C-r>'])).toBe('two');

  // A change and the typing it started go back in one step.
  expect(await text('one two', 0, [...split('ciwXYZ'), 'Escape', 'u'])).toBe('one two');
});

test('the owner’s Space mappings work in normal and visual mode', async ({ page }) => {
  await setKeybindings(page, {
    vimMappings: [
      { mode: 'normal', from: '<Space>x', to: 'x' },
      { mode: 'visual', from: '<Space>u', to: 'U' },
    ],
  });

  expect((await run(page, 'abc', 0, split(' x'))).text).toBe('bc');
  expect((await run(page, 'abc', 0, split('vl u'))).text).toBe('ABc');
});

test('the same text objects as a file in Visor’s editor', async ({ page }) => {
  const text = async (value: string, at: number, sequence: string) =>
    (await run(page, value, at, split(sequence))).text;

  expect(await text(`say "hi" now`, 5, 'daq')).toBe('say  now');
  expect(await text(`say 'hi' now`, 5, 'diq')).toBe(`say '' now`);
  expect(await text(`say "hi"`, 0, 'daq')).toBe('say ');

  expect(await text('f(a, [bc], d)', 6, 'dib')).toBe('f(a, [], d)');
  expect(await text('f(a, [bc], d)', 2, 'dab')).toBe('f');

  expect(await text('f(one, two, three)', 8, 'daa')).toBe('f(one, three)');
  expect(await text('x = foo.bar(1) + 2', 9, 'dau')).toBe('x =  + 2');
  expect(await text('port 15432 open', 7, 'did')).toBe('port  open');
  expect(await text('getUserName', 4, 'die')).toBe('getName');
  expect(await text('one\ntwo', 1, 'dag')).toBe('');

  expect(await run(page, `a "hi" b`, 3, split('viq'))).toMatchObject({
    mode: 'visual',
    cursor: 4,
  });
});

test('normal mode sends, scrolls the conversation and leaves for it', async ({ page }) => {
  // Starts ready to type.
  expect((await state(page)).mode).toBe('insert');

  await run(page, 'hello', 0, ['<C-d>', '<C-u>', '<C-f>', '<C-b>']);
  expect(await body(page, 'scrolled')).toEqual([
    'scroll-half-down',
    'scroll-half-up',
    'scroll-page-down',
    'scroll-page-up',
  ]);
  expect((await state(page)).text).toBe('hello');

  // With a command waiting, Escape only drops it.
  await keys(page, ['d', 'Escape']);
  await expect(page.locator('.cm-content')).toBeFocused();

  await keys(page, ['Enter']);
  await expect.poll(() => body(page, 'sent')).toEqual(['hello']);

  // A sent message starts the next one in insert mode.
  await expect.poll(async () => (await state(page)).mode).toBe('insert');

  await keys(page, ['Escape', 'Escape']);
  await expect(page.locator('[data-vim-scroll]:focus')).toBeAttached();
});

test('the mode and what’s half typed show on the box, and jj leaves insert mode', async ({
  page,
}) => {
  const composer = page.locator('.composer');
  const label = composer.locator('.vim-toggle');
  const heldFrom = new Date('2026-01-01T09:00:00Z');

  // Vim drops the first j of jj after a moment of the page's time, which stands still here.
  await page.clock.install({ time: heldFrom });
  await page.clock.pauseAt(new Date(heldFrom.getTime() + 1000));
  await keys(page, split('hijj'));
  expect(await state(page)).toMatchObject({ text: 'hi', mode: 'normal' });
  await expect(label).toHaveText('NORMAL');

  await run(page, 'one two', 0, split('2d'));
  await expect(composer).toHaveAttribute('data-vim-pending');
  await expect(composer).toHaveAttribute('data-vim', 'normal');
  await expect(label).toHaveText('NORMAL2d');

  await keys(page, ['w']);
  expect((await state(page)).text).toBe('');
  await expect(composer).not.toHaveAttribute('data-vim-pending');

  await run(page, 'one two', 0, split('v'));
  await expect(label).toHaveText('VISUAL');
  await keys(page, ['V']);
  await expect(label).toHaveText('V-LINE');
});

const mentions = (page: Page) => page.locator('[aria-label="Mentions"]');

const fileChip = (page: Page) =>
  page.locator('.cm-content [data-mention="file"][title="a/app.ts"]');

test('a file mention takes its keys first, and only opens while typing', async ({ page }) => {
  // Resting after an @ in normal mode isn't typing one. The menu would open as the page renders
  // the text, so it's checked a frame after that.
  await run(page, 'see @app now', 8, []);
  await expect(page.locator('.composer')).toHaveAttribute('data-vim', 'normal');
  await expect(page.locator('.cm-content')).toHaveText('see @app now');
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(mentions(page)).toHaveCount(0);

  await keys(page, ['i']);
  await expect(mentions(page)).toHaveCount(1);
  await keys(page, ['Escape']);
  await expect(mentions(page)).toHaveCount(0);
  expect((await state(page)).mode).toBe('insert');

  await run(page, '', 0, ['A', ...split('read @app')]);
  await expect(mentions(page).locator('[data-mention=file][title="a/app.ts"]')).toBeAttached();
  await keys(page, ['Enter']);
  await expect(fileChip(page)).toBeAttached();
  expect(await body(page, 'sent')).toEqual([]);
  expect((await state(page)).text).toBe('read @a/app.ts ');
});

const images = (page: Page) => page.locator('.composer .image-chip');

const offers = async (page: Page, label: string) =>
  listSchema.parse(await page.evaluate('window.composerVim.commands()')).includes(label);

const stored = async (page: Page) => String(await page.evaluate('window.composerVim.stored()'));

const stashMention = async (page: Page) => {
  await run(page, '', 0, ['A', ...split('read @app')]);
  await expect(mentions(page).locator('[data-mention=file][title="a/app.ts"]')).toBeAttached();
  await keys(page, ['Enter']);
  await expect(fileChip(page)).toBeAttached();
  // The fixture's button stands in for pasting an image, which leaves focus in the composer.
  await page.locator('[data-attach-image]').click();
  await expect(images(page)).toHaveCount(1);
  await content(page).focus();

  await typeSequence(page, ['Alt+s']);
  await expect.poll(async () => (await state(page)).text).toBe('');
  await expect(images(page)).toHaveCount(0);
  await expect.poll(() => offers(page, 'Bring back the stashed draft')).toBe(true);
  await expect.poll(() => stored(page)).toContain('read @a/app.ts');
};

test('Option+S stashes text, file chips and images past a reload, and a send brings them back', async ({
  page,
}) => {
  await stashMention(page);

  await page.reload();
  await ready(page);
  await expect.poll(() => offers(page, 'Bring back the stashed draft')).toBe(true);
  await content(page).focus();

  await keys(page, [...split('other'), 'Enter']);
  await expect.poll(() => body(page, 'sent')).toEqual(['other']);
  expect(JSON.parse((await body(page, 'sentImages'))[0] ?? 'null')).toEqual([]);

  // Back without a key, and the slot is empty again.
  await expect.poll(async () => (await state(page)).text).toBe('read @a/app.ts ');
  await expect(fileChip(page)).toBeAttached();
  await expect(images(page)).toHaveCount(1);
  await expect.poll(() => offers(page, 'Stash the draft')).toBe(true);
  expect(await stored(page)).toBe('{}');

  await keys(page, ['Enter']);
  await expect.poll(async () => (await body(page, 'sent')).length).toBe(2);
  expect((await body(page, 'sent'))[1]).toBe('read @a/app.ts');
  expect(JSON.parse((await body(page, 'sentImages'))[1] ?? 'null')).toHaveLength(1);
  expect(JSON.parse((await body(page, 'sentMentions'))[1] ?? 'null')).toEqual([
    { folder: '/project-a', path: 'a/app.ts' },
  ]);
});

test('stashing over a stash swaps them, on whatever key the owner sets', async ({ page }) => {
  const text = async () => (await state(page)).text;

  await setKeybindings(page, { 'edit.stash': ['Alt+x'] });
  await keys(page, split('first'));
  // Option+S no longer stashes, so it types its ß as a Mac's does.
  await typeSequence(page, ['Alt+s']);
  await expect.poll(text).toBe('firstß');

  await typeSequence(page, ['Alt+x']);
  await expect.poll(text).toBe('');
  await keys(page, split('second'));
  await typeSequence(page, ['Alt+x']);
  await expect.poll(text).toBe('firstß');
  await typeSequence(page, ['Alt+x']);
  await expect.poll(text).toBe('second');
});
