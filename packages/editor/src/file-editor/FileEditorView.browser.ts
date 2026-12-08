import type { Page } from '@playwright/test';
import { typeSequence } from '@visor/testing/browser/browser.fixture';

import { expect, line, status, test, whichKey } from './file-editor-page.fixture';

const FOLDABLE =
  'function one() {\n  const a = 1;\n  const b = 2;\n}\n\nfunction two() {\n  return 2;\n}\n\nconst last = 3;\n';

const rows = (page: Page) => page.locator('.cm-line');

const showFoldable = async (page: Page) => {
  await page.evaluate(`changeOnDisk(${JSON.stringify(FOLDABLE)})`);
  await expect(
    page.locator(`.cm-foldGutter .cm-gutterElement:not([style*='hidden']) .cm-fold-marker`),
  ).toHaveCount(2);
  await page
    .locator('.file-review-bar')
    .getByRole('button', { name: 'Accept all', exact: true })
    .click();
  await expect(page.locator('.file-review-bar')).toHaveCount(0);
};

test('za, zc, zo, zM and zR fold from anywhere in a block, and the cursor stays out', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await showFoldable(page);

  await typeSequence(page, 'jza');
  await expect(rows(page).first()).toHaveText('function one() {…}');
  await expect(status(page)).toContainText('Ln 1');

  await typeSequence(page, 'zc');
  await expect(rows(page).first()).toHaveText('function one() {…}');

  await typeSequence(page, 'zo');
  await expect(rows(page).first()).toHaveText('function one() {');

  await typeSequence(page, 'jzc');
  await expect(rows(page).first()).toHaveText('function one() {…}');

  await typeSequence(page, 'zR');
  await expect(rows(page)).toHaveCount(11);

  await typeSequence(page, 'zM');
  await expect(rows(page)).toHaveCount(6);
  await expect(rows(page).nth(2)).toHaveText('function two() {…}');

  await typeSequence(page, 'zR');
  await expect(rows(page)).toHaveCount(11);

  await page.keyboard.type('z');
  await expect(whichKey(page).getByText('M', { exact: true })).toBeVisible();
  expect(await whichKey(page).allTextContents()).toEqual(
    expect.arrayContaining(['a', 'c', 'o', 'R', 'M']),
  );
  await page.keyboard.type('z');
});

test('a line with nothing to fold says so', async ({ page, openEditor }) => {
  await openEditor();
  await typeSequence(page, 'za');
  await expect(status(page)).toContainText('Nothing to fold here');
});

test('j and k take a fold as one line, with counts, and keep the column', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await showFoldable(page);
  await typeSequence(page, 'zM');
  await expect(rows(page)).toHaveCount(6);

  const reach = async (typed: string, where: string) => {
    await typeSequence(page, typed);
    await expect(status(page)).toContainText(where);
  };

  await reach('j', 'Ln 5,');
  await reach('j', 'Ln 6,');
  await reach('j', 'Ln 9,');
  await reach('k', 'Ln 6,');
  await reach('k', 'Ln 5,');
  await reach('k', 'Ln 1,');
  await reach('3j', 'Ln 9,');
  await reach('2k', 'Ln 5,');
  await reach('gg', 'Ln 1,');
  await reach('lll', 'Col 4');
  await reach('j', 'Ln 5, Col 1');
  await reach('j', 'Ln 6, Col 4');
  await expect(rows(page)).toHaveCount(6);
});

test('dd and yy take a closed fold whole, and undo brings it back', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await showFoldable(page);
  await typeSequence(page, 'zadd');
  await expect(rows(page).getByText('function one() {…}', { exact: true })).toHaveCount(0);
  expect(await page.evaluate('documentText()')).toBe(FOLDABLE.slice(FOLDABLE.indexOf('\n}\n') + 3));
  await page.keyboard.type('u');
  await expect.poll(() => page.evaluate('documentText()')).toBe(FOLDABLE);
  await expect(status(page)).toContainText('Ln 1');
});

test('without Vim, Alt-drag selects a rectangle', async ({ page, openEditor }) => {
  await openEditor();
  await page.evaluate('vimOff()');
  await expect(status(page)).not.toContainText('NORMAL');

  const point = async (index: number, column: number) => {
    const box = await line(page, index).boundingBox();

    if (!box) throw new Error(`Line ${index} isn't showing.`);

    return { x: box.x + 6 + 8 * column, y: box.y + box.height / 2 };
  };

  const [from, to] = await Promise.all([point(0, 0), point(2, 5)]);

  await page.keyboard.down('Alt');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(() => page.evaluate('selectionCount()')).toBe(3);
});

test('with Vim on there’s still one cursor, and ⌘D leaves its keys alone', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  // Ctrl-D belongs to Vim on Linux; only the Mac shortcut must pass through untouched.
  await page.keyboard.press('Meta+d');
  await page.keyboard.type('j');
  await expect(status(page)).toContainText('Ln 2');
  expect(await page.evaluate('selectionCount()')).toBe(1);
});

test('the status line has the language, indent, line endings and what’s selected', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await expect(status(page)).toContainText('TypeScript');
  await expect(status(page)).toContainText('Spaces: 2');
  await expect(status(page)).toContainText('LF');
  await expect(status(page)).toContainText('4 lines');

  await page.evaluate(`changeOnDisk('\\tone\\n\\ttwo\\n\\tthree\\n')`);
  await expect(status(page)).toContainText('Tabs');

  await typeSequence(page, 'vj');
  await expect(status(page)).toContainText(/2 lines, \d+ chars · Ln 2/);
  await page.keyboard.type('v');
  await expect(status(page)).toContainText('4 lines');

  await page.evaluate(`changeOnDisk('one\\r\\ntwo\\r\\n')`);
  await expect(status(page)).toContainText('CRLF');
});

test('the status line has a Save button once there’s something to save', async ({
  page,
  openEditor,
}) => {
  const { saves } = await openEditor();
  const button = status(page).getByRole('button', { name: 'Save', exact: true });

  await expect(button).toHaveCount(0);
  await page.keyboard.type('Ohello');
  await page.keyboard.press('Escape');
  await button.click();
  await expect.poll(() => saves.length).toBe(1);
});
