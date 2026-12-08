import { typeSequence } from '@visor/testing/browser/browser.fixture';

import {
  expect,
  languageLoaded,
  line,
  lines,
  opening,
  status,
  test,
  whichKey,
} from './file-editor-page.fixture';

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

test('which-key offers gc and what can follow it', async ({ page, openEditor }) => {
  await openEditor({ search: opening() });
  await page.keyboard.type('g');
  await expect(whichKey(page).getByText('c', { exact: true })).toBeVisible();
  await page.keyboard.type('c');
  await expect(whichKey(page)).toHaveText(['c', 'a', 'i']);
  await page.keyboard.press('Escape');
});
