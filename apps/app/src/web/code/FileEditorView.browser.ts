// In a real browser: folds, wrapping, numbers and guides in the Code view, past comments too.
import type { Page } from '@playwright/test';
import { status } from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';
import * as z from 'zod';

import {
  boxLabel,
  boxText,
  cards,
  chips,
  ex,
  expect,
  keys,
  lineBeforeBox,
  pressBoxButton,
  test,
  typeInBox,
} from './code-editor-page.fixture';

const FOLDABLE =
  'function one() {\n  const a = 1;\n  const b = 2;\n}\n\nfunction two() {\n  return 2;\n}\n\nconst last = 3;\n';

const FOLD_MARKER = `.cm-foldGutter .cm-gutterElement:not([style*='hidden']) .cm-fold-marker`;

const NUMBER = `.cm-lineNumbers .cm-gutterElement:not([style*='hidden'])`;

const WRAPPABLE = `const long = "${'word '.repeat(200)}";\nconst second = 2;\nconst third = 3;\n`;

const rows = (page: Page) => page.locator('.cm-line');

const numbers = (page: Page) => page.locator(NUMBER);

const mainContent = (page: Page) => page.locator('.cm-content').first();

const changeOnDisk = (page: Page, text: string) =>
  page.evaluate(`changeOnDisk(${JSON.stringify(text)})`);

const showFoldable = async (page: Page) => {
  await changeOnDisk(page, FOLDABLE);
  await expect(page.locator(FOLD_MARKER)).toHaveCount(2);
  // It's only here to bring the text, so there's nothing about it to review.
  await page.locator('.file-review-bar button').getByText('Accept all', { exact: true }).click();
  await expect(page.locator('.file-review-bar')).toHaveCount(0);
};

const wrapping = (page: Page) => page.locator('.cm-lineWrapping');

const SettingsSchema = z.object({ state: z.object({ wordWrap: z.boolean() }) });

const savedWordWrap = async (page: Page) => {
  const saved = await page.evaluate(() => localStorage.getItem('visor:editor:settings'));

  return SettingsSchema.parse(JSON.parse(saved ?? 'null')).state.wordWrap;
};

test('the fold column sits left of the numbers, keeps focus, and leaves the plus alone', async ({
  page,
  openCode,
}) => {
  await openCode();
  await showFoldable(page);

  const left = async (selector: string) =>
    (await page.locator(selector).first().boundingBox())?.x ?? 0;

  expect(await left('.cm-foldGutter')).toBeLessThan(await left('.cm-gutter.cm-lineNumbers'));

  await page.locator(FOLD_MARKER).first().click();
  await expect(rows(page).first()).toHaveText('function one() {…}');

  // Still in the file, and the cursor's line is the fold's.
  await keys(page, 'j');
  await expect(status(page)).toContainText('Ln 5');

  await page.locator(`${FOLD_MARKER}.cm-fold-closed`).first().click();
  await expect(rows(page).first()).toHaveText('function one() {');
  expect(await status(page).textContent()).toContain('Ln 5');

  // A click on a number still opens a comment on that line.
  await page.locator('.cm-lineNumbers .cm-gutterElement').getByText('2', { exact: true }).click();
  await typeInBox(page, 'hi');
  await expect(boxLabel(page)).toContainText('src/app.ts:2');
});

test('a comment on folded lines stays in sight under the fold, and goes back after', async ({
  page,
  openCode,
}) => {
  await openCode();
  await showFoldable(page);
  await keys(page, 'jgCl');
  await typeInBox(page, 'a card here');
  await pressBoxButton(page, 'Add to next message');
  await expect(chips(page)).toHaveCount(1);
  await expect(cards(page)).toHaveCount(1);

  const lineBeforeCard = page
    .locator('.cm-content .file-editor-comment')
    .locator('xpath=preceding-sibling::*[1]');

  await expect(lineBeforeCard).toHaveText('  const a = 1;');

  await mainContent(page).focus();
  await keys(page, 'za');
  await expect(lineBeforeCard).toHaveText('function one() {…}');
  await expect(cards(page)).toHaveCount(1);
  await expect(chips(page)).toHaveText(['app.ts:2 · a card here']);

  await keys(page, 'j');
  await keys(page, 'k');
  await keys(page, 'zo');
  await expect(lineBeforeCard).toHaveText('  const a = 1;');
});

test('a box being written stays open when its lines fold', async ({ page, openCode }) => {
  await openCode();
  await showFoldable(page);
  await keys(page, 'jgCl');
  await typeInBox(page, 'still here');
  await mainContent(page).focus();
  await keys(page, 'zM');
  await expect(lineBeforeBox(page)).toHaveText('function one() {…}');
  expect(await boxText(page)).toBe('still here');

  // Moved under the fold, it still tells the lines below when it changes size.
  await page.locator('.file-editor-comment').evaluate((box: HTMLElement) => {
    box.style.height = '300px';
  });
  await expect
    .poll(() =>
      page.evaluate((selector) => {
        const top = (element: Element | undefined) =>
          Math.round(element?.getBoundingClientRect().top ?? Number.NaN);

        // The file's own lines, not the comment box's.
        const fileLine = document
          .querySelector('.cm-content')
          ?.querySelectorAll(':scope > .cm-line')[1];

        const number = document.querySelectorAll(selector)[1];

        return top(fileLine) > 300 && Math.abs(top(fileLine) - top(number)) <= 2;
      }, NUMBER),
    )
    .toBe(true);
});

test('wrapping keeps j on real lines and gj on rows, past a card too', async ({
  page,
  openCode,
}) => {
  await openCode();
  await changeOnDisk(page, WRAPPABLE);
  await expect(status(page)).toContainText('4 lines');
  expect(await wrapping(page).count()).toBe(0);

  await ex(page, 'set wrap');
  await expect(wrapping(page).first()).toBeAttached();

  await keys(page, 'gj');
  await expect(status(page)).toContainText(/Ln 1, Col (?!1\b)/);
  await keys(page, 'j');
  await expect(status(page)).toContainText('Ln 2');
  await keys(page, 'gCl');
  await typeInBox(page, 'a card here');
  await pressBoxButton(page, 'Add to next message');
  await expect(chips(page)).toHaveCount(1);
  await mainContent(page).focus();
  await keys(page, 'j');
  await expect(status(page)).toContainText('Ln 3');
  await keys(page, 'gk');
  await expect(status(page)).toContainText('Ln 2');
  await keys(page, 'gg');
  await keys(page, '2j');
  await expect(status(page)).toContainText('Ln 3');

  await ex(page, 'set nowrap');
  await expect(wrapping(page)).toHaveCount(0);

  await keys(page, ' uw');
  await expect(wrapping(page).first()).toBeAttached();
  expect(await status(page).textContent()).toContain('Word wrap on');
  await keys(page, ' uw');
  await expect(wrapping(page)).toHaveCount(0);
  expect(await savedWordWrap(page)).toBe(false);
});

test('relative numbers count rows to the cursor, while comments use real ones', async ({
  page,
  openCode,
}) => {
  await openCode();
  await showFoldable(page);
  await keys(page, 'zM');
  await expect(rows(page)).toHaveCount(6);
  await expect(numbers(page)).toHaveText(['1', '5', '6', '9', '10', '11']);

  await ex(page, 'set relativenumber');
  await expect(numbers(page)).toHaveText(['1', '1', '2', '3', '4', '5']);

  // Each number is the count that gets there.
  await keys(page, '3j');
  await expect(status(page)).toContainText('Ln 9');
  await expect(numbers(page)).toHaveText(['3', '2', '1', '9', '1', '2']);

  await keys(page, 'zR');
  await expect(rows(page)).toHaveCount(11);
  await expect(numbers(page).first()).toHaveText('8');

  await numbers(page).nth(1).click();
  await typeInBox(page, 'hi');
  await expect(boxLabel(page)).toContainText('src/app.ts:2');
  await pressBoxButton(page, 'Cancel');
  await mainContent(page).focus();

  await ex(page, 'set number');
  await expect(numbers(page).first()).toHaveText('1');
  expect((await numbers(page).allTextContents()).slice(0, 3)).toEqual(['1', '2', '3']);

  await keys(page, ' uL');
  await expect(numbers(page).first()).toHaveText('8');
  expect(await status(page).textContent()).toContain('Relative line numbers on');
});

test('without Vim, the next match adds a cursor, and everything else uses the main one', async ({
  page,
  openCode,
}) => {
  const { saves } = await openCode();
  const selections = () => page.evaluate('selectionCount()');

  await page.evaluate('vimOff()');
  await expect(status(page)).not.toContainText('NORMAL');
  await mainContent(page).focus();

  for (const _press of [1, 2, 3]) await page.keyboard.press('ControlOrMeta+d');

  await expect.poll(selections).toBe(3);
  expect(await status(page).textContent()).toContain('3 lines, 15 chars');

  await numbers(page).nth(1).click();
  await typeInBox(page, 'one line');
  await expect(boxLabel(page)).toContainText('src/app.ts:2');
  await pressBoxButton(page, 'Cancel');
  await mainContent(page).focus();
  await expect.poll(selections).toBe(3);

  await page.keyboard.type('let');
  await expect
    .poll(() => page.evaluate('documentText()'))
    .toBe('let first = 1;\nlet second = 2;\nlet third = 3;\n');

  await page.keyboard.press('Control+s');
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]?.text).toBe('let first = 1;\nlet second = 2;\nlet third = 3;\n');
});

test('indent guides follow the indentation, across blank lines, and turn off', async ({
  page,
  openCode,
}) => {
  await openCode();
  await changeOnDisk(page, 'if (a) {\n  if (b) {\n    c();\n\n    d();\n  }\n}\n');
  await expect(status(page)).toContainText('8 lines');

  const guides = () =>
    rows(page).evaluateAll((lines: HTMLElement[]) =>
      lines.map((row) => row.style.getPropertyValue('--indent-guides') || '0'),
    );

  const indentGuides = page.locator('.cm-indent-guides');

  await expect(indentGuides.first()).toBeAttached();
  expect(await guides()).toEqual(['0', '1', '2', '2', '2', '1', '0', '0']);
  await expect(indentGuides.first()).toHaveCSS('background-image', /repeating-linear-gradient/);

  await keys(page, ' ug');
  await expect(indentGuides).toHaveCount(0);
  expect(await status(page).textContent()).toContain('Indent guides off');
});

test('with the file read-only, all of this still works and nothing changes', async ({
  page,
  openCode,
}) => {
  await openCode();
  await showFoldable(page);
  await page.evaluate('makeReadOnly()');

  await keys(page, 'za');
  await expect(rows(page).first()).toHaveText('function one() {…}');
  await keys(page, 'j');
  await expect(status(page)).toContainText('Ln 5');
  await keys(page, ' uw');
  await expect(wrapping(page).first()).toBeAttached();
  await keys(page, ' uL');
  await expect(numbers(page).first()).toHaveText('1');
  await expect(page.locator('.cm-indent-guides').first()).toBeAttached();
  await keys(page, 'vj');
  await expect(status(page)).toContainText('2 lines, ');
  await keys(page, 'v');
  await keys(page, 'kk');
  await keys(page, 'zo');
  await expect(rows(page)).toHaveCount(11);

  expect(await page.evaluate('documentText()')).toBe(FOLDABLE);
});
