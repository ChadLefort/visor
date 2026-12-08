import { expect, languageLoaded, line, lines, opening, test } from './file-editor-page.fixture';

const PAGE = { path: 'src/page.html', text: '<div>\n  hello\n</div>\n' };
const JSX_FILE = { path: 'src/App.tsx', text: 'const a = <Box>\n  hi\n</Box>;\n' };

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
