import { typeSequence } from '@visor/testing/browser/browser.fixture';

import {
  expect,
  line,
  lines,
  opening,
  status,
  test,
  whichKey,
  WORDS,
} from './file-editor-page.fixture';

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

test("plain S, d, c and y keep Vim's meaning beside surround", async ({ page, openEditor }) => {
  await openEditor({ search: opening(WORDS) });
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
