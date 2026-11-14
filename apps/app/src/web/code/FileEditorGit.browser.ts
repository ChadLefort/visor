// In a real browser: what Git's HEAD has, beside the Code view's editor and under Space g.
import type { Page } from '@playwright/test';
import { line, status } from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';

import { boxLabel, expect, keys, test } from './code-editor-page.fixture';

const HEAD = 'const first = 1;\nconst old = "<b>2</b>";\nconst third = 3;\nconst gone = 4;\n';

const CHANGED = { '2': 'changed', '3': 'removed' };

// Each mark beside a line, by the number it's beside.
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

const marksAre = (page: Page, expected: Record<string, string>) =>
  expect.poll(() => gitMarks(page)).toEqual(expected);

const popupText = (page: Page) =>
  page.evaluate(() => document.querySelector('.cm-git-popup')?.textContent ?? '');

const numberPlace = async (page: Page, number: string) => {
  const box = await page
    .locator('.cm-lineNumbers .cm-gutterElement')
    .getByText(number, { exact: true })
    .boundingBox();

  const { x = 0, y = 0, width = 0, height = 0 } = box ?? {};

  return { x: x + width / 2, y: y + height / 2, right: x + width };
};

test('a file HEAD doesn’t have shows no marks and says so', async ({ page, openCode }) => {
  const { heads } = await openCode();

  await expect.poll(() => heads.length).toBe(1);
  expect(await gitMarks(page)).toEqual({});
  await page.keyboard.type(']h');
  await expect(status(page)).toContainText('No changes from HEAD');
  await keys(page, ' gB');
  await expect(status(page)).toContainText('Not committed yet');
});

test('Space g h p and Space g d show what HEAD has, as text, and Esc closes it', async ({
  page,
  openCode,
}) => {
  await openCode({ head: HEAD });
  await marksAre(page, CHANGED);

  await keys(page, 'j gd');
  await expect.poll(() => popupText(page)).toBe('const old = "<b>2</b>";');
  await expect(page.locator('.cm-git-popup b')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect.poll(() => popupText(page)).toBe('');
  expect(await status(page).textContent()).not.toContain('INSERT');

  await keys(page, 'j ghp');
  await expect.poll(() => popupText(page)).toBe('const gone = 4;');

  // Anything moving closes it, and a line with no change says so.
  await keys(page, 'gg');
  await expect.poll(() => popupText(page)).toBe('');
  await keys(page, ' gd');
  await expect(status(page)).toContainText('No change on this line');

  await keys(page, 'Onew');
  await page.keyboard.press('Escape');
  await keys(page, ' ghp');
  await expect(status(page)).toContainText('HEAD has nothing here');
});

test('Space g h r reverts a change as one edit that u undoes, saving nothing', async ({
  page,
  openCode,
}) => {
  const { saves } = await openCode({ head: HEAD });

  await marksAre(page, CHANGED);

  await keys(page, 'j ghr');
  await expect(line(page, 1)).toHaveText('const old = "<b>2</b>";');
  await marksAre(page, { '3': 'removed' });
  expect(await status(page).textContent()).toContain('Unsaved');

  await keys(page, 'j ghr');
  await expect(line(page, 3)).toHaveText('const gone = 4;');
  await marksAre(page, {});

  await keys(page, 'u');
  await expect(line(page, 3)).not.toHaveText('const gone = 4;');
  await keys(page, 'u');
  await expect(line(page, 1)).toHaveText('const second = 2;');
  await marksAre(page, CHANGED);
  expect(await status(page).textContent()).not.toContain('Unsaved');
  expect(saves).toHaveLength(0);
});

test('a read-only file shows its changes but won’t revert them', async ({ page, openCode }) => {
  await openCode({ head: HEAD });
  await marksAre(page, CHANGED);
  await page.evaluate('makeReadOnly()');

  await keys(page, 'j ghr');
  await expect(status(page)).toContainText('read-only');
  expect(await line(page, 1).textContent()).toBe('const second = 2;');

  await keys(page, ' gd');
  await expect.poll(() => popupText(page)).toContain('const old');
});

test('Space g B blames the line HEAD has, and what a commit says stays text', async ({
  page,
  openCode,
}) => {
  const { blames } = await openCode({ head: HEAD });

  await marksAre(page, CHANGED);

  // The last line now is line 5 in HEAD, past the removed line above it.
  await keys(page, 'G gB');
  await expect.poll(() => popupText(page)).toContain('Fix the thing');
  expect(blames).toEqual(['5']);

  const text = await popupText(page);

  expect(text).toContain('abcdef01');
  expect(text).not.toContain('abcdef012');
  expect(text).toContain('Ada <i>Lovelace</i>');
  expect(text).toContain('<img src=x');
  expect(
    await page.evaluate(() =>
      Boolean(
        document.querySelector('.cm-git-popup img, .cm-git-popup i') ||
        (globalThis as { injected?: boolean }).injected,
      ),
    ),
  ).toBe(false);

  await page.keyboard.press('Escape');
  await expect.poll(() => popupText(page)).toBe('');

  // A line HEAD doesn't have needs no server to know.
  await keys(page, 'ggj gB');
  await expect(status(page)).toContainText('Not committed yet');
  expect(blames).toHaveLength(1);
});

test('Space g D says where a diff is, with no diff for a plain folder', async ({
  page,
  openCode,
}) => {
  await openCode();
  await keys(page, ' gD');
  await expect(status(page)).toContainText('on DEMO-1');
  await page.evaluate('noConversations()');
  await keys(page, 'l gD');
  await expect(status(page)).toContainText('Only a ticket or chat');
});

test('Space lists Git, and Changes under it', async ({ page, openCode }) => {
  await openCode({ head: HEAD });

  const entries = () => page.locator('.which-key li').allTextContents();

  await page.keyboard.press(' ');
  await expect.poll(entries).toContain('g+Git');
  await page.keyboard.press('g');
  await expect.poll(entries).toContain('h+Changes');
  expect(await entries()).toEqual(expect.arrayContaining(['BBlame this line']));
  await page.keyboard.press('h');
  await expect.poll(entries).toContain('rRevert this change');
  await page.keyboard.press('Escape');
  await expect(page.locator('.which-key li')).toHaveCount(0);
});

test('the plus reaches over the mark beside its number, and still takes the click', async ({
  page,
  openCode,
}) => {
  await openCode({ head: HEAD });
  await marksAre(page, CHANGED);

  const at = await numberPlace(page, '2');
  const plus = { x: at.right + 3, y: at.y };

  await page.mouse.move(at.x, at.y);
  await page.mouse.move(plus.x, plus.y);

  expect(
    await page.evaluate(({ x, y }) => {
      const under = document.elementFromPoint(x, y);

      return (
        under?.closest('.cm-lineNumbers') !== null &&
        getComputedStyle(under as Element, '::after').content === '"+"'
      );
    }, plus),
  ).toBe(true);

  await page.mouse.down();
  await page.mouse.up();
  await expect(boxLabel(page)).toContainText('src/app.ts:2');
});

test('dragging over line numbers with marks comments on those lines', async ({
  page,
  openCode,
}) => {
  await openCode({ head: HEAD });
  await marksAre(page, CHANGED);

  const [from, to] = await Promise.all([numberPlace(page, '2'), numberPlace(page, '3')]);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y);
  await expect(page.locator('.cm-comment-drag')).toHaveCount(2);
  await page.mouse.up();
  await expect(boxLabel(page)).toContainText('src/app.ts:2-3');
});
