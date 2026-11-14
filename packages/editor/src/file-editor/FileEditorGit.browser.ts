// In a real browser: Git marks are CodeMirror decorations that follow typing, in computed colors.
import type { Page } from '@playwright/test';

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

const HEAD = 'const first = 1;\nconst old = "<b>2</b>";\nconst third = 3;\nconst gone = 4;\n';

// Each mark by the number of the line it sits beside.
const gitMarks = (page: Page) =>
  page.evaluate(() => {
    const numbers = [
      ...document.querySelectorAll('.cm-lineNumbers .cm-gutterElement:not([style*="visibility"])'),
    ];

    const marks: Record<string, string> = {};

    for (const name of ['added', 'changed', 'removed', 'removed-top'])
      for (const mark of document.querySelectorAll(`.cm-git-${name}`)) {
        const { top } = mark.getBoundingClientRect();
        const number = numbers.find((item) => item.getBoundingClientRect().top === top);

        marks[number?.textContent ?? ''] = name;
      }

    return marks;
  });

const marksShow = (page: Page, expected: Record<string, string>) =>
  expect.poll(() => gitMarks(page)).toEqual(expected);

const OPENED = { '2': 'changed', '3': 'removed' };

test('marks follow typing with no more requests', async ({ page, openEditor }) => {
  const { heads } = await openEditor({ head: HEAD });

  await marksShow(page, OPENED);
  expect(heads).toEqual(['src/app.ts']);

  await page.keyboard.type('Onew');
  await page.keyboard.press('Escape');
  await marksShow(page, { '1': 'added', '3': 'changed', '4': 'removed' });

  await page.keyboard.type('u');
  await marksShow(page, OPENED);
  expect(heads).toHaveLength(1);
});

test('marks take the theme’s Git colors', async ({ page, openEditor }) => {
  await openEditor({ head: HEAD });
  await marksShow(page, OPENED);
  expect(
    await page.evaluate(() => {
      const color = (name: string) => {
        const probe = document.body.appendChild(document.createElement('div'));

        probe.style.color = `var(${name})`;

        const value = getComputedStyle(probe).color;

        probe.remove();

        return value;
      };

      const changed = document.querySelector('.cm-git-changed');
      const removed = document.querySelector('.cm-git-removed');

      return (
        changed !== null &&
        removed !== null &&
        getComputedStyle(changed).borderLeftColor === color('--git-modified') &&
        getComputedStyle(removed, '::before').backgroundColor === color('--git-deleted')
      );
    }),
  ).toBe(true);
});

test('a save asks for HEAD again', async ({ page, openEditor }) => {
  const { heads } = await openEditor({ head: HEAD });

  await marksShow(page, OPENED);
  await page.keyboard.type('Onew');
  await page.keyboard.press('Escape');
  await command(page, ':w');
  await expect(status(page)).toContainText('Saved');
  await expect.poll(() => heads.length).toBe(2);
});

test('a change on disk asks for HEAD again and compares what arrived', async ({
  page,
  openEditor,
}) => {
  const { heads } = await openEditor({ head: HEAD });

  await marksShow(page, OPENED);
  await page.evaluate(`changeOnDisk(${JSON.stringify(HEAD)})`);
  await expect.poll(() => heads.length).toBe(2);
  await marksShow(page, {});
});

test(']h and [h go round the changes, and Ctrl-O comes back', async ({ page, openEditor }) => {
  await openEditor({ head: HEAD });
  await marksShow(page, OPENED);

  await page.keyboard.type(']h');
  await expect(status(page)).toContainText('Change 1 of 2');
  await page.keyboard.type('l');
  await expect(status(page)).toContainText('Ln 2, Col 2');

  await page.keyboard.type(']h');
  await expect(status(page)).toContainText('Change 2 of 2');
  await page.keyboard.type(']h');
  await expect(status(page)).toContainText('Change 1 of 2');
  await page.keyboard.type('[h');
  await expect(status(page)).toContainText('Change 2 of 2');
  await page.keyboard.type('l');
  await expect(status(page)).toContainText('Ln 3');

  await page.keyboard.press('Control+o');
  await expect(status(page)).toContainText('Ln 2');
  await page.keyboard.press('Escape');
});

test('a right click offers what Git knows about the line, and acts on the line clicked', async ({
  page,
  openEditor,
}) => {
  await openEditor({ head: HEAD });
  await marksShow(page, OPENED);
  await openMenu(page, 1);

  expect(await menuItems(page).allTextContents()).toEqual(
    expect.arrayContaining([
      'Show what HEAD has here',
      'Revert this change',
      'Blame this line',
      'Open this file’s changes in the diff',
    ]),
  );

  await pickFromMenu(page, 'Revert this change');
  await expect(line(page, 1)).toHaveText('const old = "<b>2</b>";');

  // Once the closing menu has handed focus back.
  await expect(page.locator('.cm-content')).toBeFocused();
  await page.keyboard.type('u');
  await expect(line(page, 1)).toHaveText('const second = 2;');

  // With no change there, and read-only, what would do nothing isn't offered.
  await page.evaluate('makeReadOnly()');
  await openMenu(page, 0);

  const items = await menuItems(page).allTextContents();

  expect(items).toContain('Blame this line');
  expect(items).not.toContain('Show what HEAD has here');
  expect(items).not.toContain('Revert this change');
});
