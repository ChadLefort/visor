import {
  expect,
  languageLoaded,
  line,
  lines,
  opening,
  status,
  test,
} from './file-editor-page.fixture';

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
