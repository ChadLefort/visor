// In a real browser: it right-clicks CodeMirror's lines where they show and edits through Vim.
import type { Page } from '@playwright/test';
import { backendCaughtUp } from '@visor/testing/browser.fixture';

import {
  command,
  expect,
  line,
  menuItems,
  openMenu,
  pickFromMenu,
  status,
  test,
} from './file-editor-page.fixture';

const backInTheFile = (page: Page) => expect(page.locator('.cm-content')).toBeFocused();

// A clipboard that keeps what's written, and holds what's read.
const fakeClipboard = (page: Page, holds = '') =>
  page.evaluate((held) => {
    Object.assign(globalThis, { clipped: [] });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) =>
          (globalThis as unknown as { clipped: string[] }).clipped.push(text),
        readText: async () => held,
      },
    });
  }, holds);

const clipped = (page: Page) => page.evaluate('globalThis.clipped');

const EVERYTHING = [
  'Comment on this line',
  'Add to next message',
  'Comment on this file',
  'Explain this',
  'Fix this',
  'Go to definition',
  'Go to type definition',
  'Go to implementation',
  'Find references',
  'Rename',
  'Code actions',
  'Cut',
  'Copy',
  'Paste',
  'Copy path and line',
];

test('a right click moves the cursor there and offers what can be done', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await openMenu(page, 1);

  await expect(status(page)).toContainText('Ln 2');
  await expect(status(page)).toContainText('NORMAL');
  await expect(menuItems(page)).toHaveText(EVERYTHING);

  await page.keyboard.press('Escape');
  await expect(menuItems(page)).toHaveCount(0);
  await backInTheFile(page);
  await expect(status(page)).toContainText('NORMAL');
});

test('a right click inside a selection keeps it, for its menu to act on', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await fakeClipboard(page);
  await page.keyboard.type('Vj');
  await expect(status(page)).toContainText('V-LINE');
  await openMenu(page, 1);

  await expect(menuItems(page).first()).toHaveText('Comment on lines 1-2');

  await pickFromMenu(page, 'Copy');
  await expect.poll(() => clipped(page)).toEqual(['const first = 1;\nconst second = 2;\n']);
});

test('a right click outside a selection drops it and leaves visual mode', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await page.keyboard.type('viw');
  await expect(status(page)).toContainText('VISUAL');
  await openMenu(page, 2);
  await expect(status(page)).toContainText('NORMAL');
  await expect(status(page)).toContainText('Ln 3');
  await expect(menuItems(page).first()).toHaveText('Comment on this line');
});

test('cut and paste each undo as one step', async ({ page, openEditor }) => {
  await openEditor();
  await fakeClipboard(page, 'pasted ');
  await page.keyboard.type('viw');
  await expect(status(page)).toContainText('VISUAL');
  await openMenu(page, 0);
  await pickFromMenu(page, 'Cut');
  await expect(line(page, 0)).toHaveText(' first = 1;');
  expect(await clipped(page)).toEqual(['const']);
  await expect(status(page)).toContainText('NORMAL');

  await backInTheFile(page);
  await page.keyboard.press('u');
  await expect(line(page, 0)).toHaveText('const first = 1;');

  await openMenu(page, 1);
  await pickFromMenu(page, 'Paste');
  await expect(line(page, 1)).toContainText('pasted ');
  await backInTheFile(page);
  await page.keyboard.press('u');
  await expect(line(page, 1)).toHaveText('const second = 2;');
});

test('cutting whole lines in Vim takes their endings too', async ({ page, openEditor }) => {
  await openEditor();
  await fakeClipboard(page);
  await page.keyboard.type('V');
  await expect(status(page)).toContainText('V-LINE');
  await openMenu(page, 0);
  await pickFromMenu(page, 'Cut');
  await expect(line(page, 0)).toHaveText('const second = 2;');
  expect(await clipped(page)).toEqual(['const first = 1;\n']);
});

test('a clean file changed on disk keeps the cursor, and undo can’t bring back the old text', async ({
  page,
  openEditor,
}) => {
  const { saves } = await openEditor();

  await page.keyboard.type('jx');
  await page.keyboard.type('u');
  await expect(status(page)).not.toContainText('Unsaved');

  // The page's file comes from a query, so what's on disk arrives as it would from one.
  await page.evaluate(
    `window.changeOnDisk('const first = 1;\\nconst two = 2;\\nconst third = 3;\\n')`,
  );
  await expect(line(page, 1)).toHaveText('const two = 2;');
  await expect(status(page)).toContainText('Ln 2');
  await expect(status(page)).not.toContainText('Unsaved');

  // Handled before the press returns, as Vim's undo is.
  await page.keyboard.press('u');
  await expect(line(page, 1)).toHaveText('const two = 2;');
  await expect(status(page)).not.toContainText('Unsaved');
  await backendCaughtUp(page);
  expect(saves).toEqual([]);
});

test('Esc during a drag over line numbers cancels it, click included', async ({
  page,
  openEditor,
}) => {
  await openEditor();

  const number = page.locator('.cm-lineNumbers .cm-gutterElement', { hasText: /^2$/ });
  const box = await number.boundingBox();

  if (!box) throw new Error('Line 2 has no number showing.');

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator('.cm-comment-drag')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.cm-comment-drag')).toHaveCount(0);
  await page.mouse.up();
  await backendCaughtUp(page);
  await expect(page.locator('.file-editor-comment')).toHaveCount(0);
});

test('read-only: nothing typed changes the file, and it says why', async ({ page, openEditor }) => {
  const { saves } = await openEditor({ search: '?read-only' });

  await expect(status(page)).toContainText('Read-only');

  await page.keyboard.type('dd');
  await page.keyboard.type('x');
  await page.keyboard.type('ihello');
  await page.keyboard.press('Escape');
  await page.keyboard.type('p');
  await expect(line(page, 0)).toHaveText('const first = 1;');
  await expect(status(page)).toContainText('NORMAL');
  await expect(status(page)).not.toContainText('Unsaved');

  await command(page, ':w');
  await expect(status(page)).toContainText('Turn on Edit files in Visor');
  expect(saves).toEqual([]);
  await expect(page.locator('.cm-content')).toHaveAttribute('contenteditable', 'true');
});

test('read-only: the menu offers what doesn’t change the file', async ({ page, openEditor }) => {
  await openEditor({ search: '?read-only' });
  await openMenu(page, 1);
  await expect(menuItems(page)).toHaveText(
    EVERYTHING.filter((item) => !['Rename', 'Code actions', 'Cut', 'Paste'].includes(item)),
  );
});

test('read-only: a file changed on disk still shows', async ({ page, openEditor }) => {
  await openEditor({ search: '?read-only' });
  await page.evaluate(`window.changeOnDisk('const first = 1;\\nfrom an agent;\\n')`);
  await expect(line(page, 1)).toHaveText('from an agent;');
  await expect(status(page)).not.toContainText('Unsaved');
});
