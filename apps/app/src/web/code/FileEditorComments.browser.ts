// In a real browser: the comment box, with its own Vim keys, and where what's written goes.
import type { Page } from '@playwright/test';
import {
  line,
  status,
  whichKey,
} from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';
import { moveTouches } from '@visor/testing/browser-touch.fixture';

import {
  boxFocused,
  boxLabel,
  boxText,
  cards,
  chips,
  commentBox,
  drawn,
  ex,
  expect,
  keys,
  lineBeforeBox,
  lineNumber,
  pressBoxButton,
  test,
  typeInBox,
} from './code-editor-page.fixture';

const boxMode = (page: Page) => page.locator('.review-comment-editor .markdown-editor');

const prompted = (page: Page) => page.locator('.file-editor-prompt-target');

const options = (page: Page) => page.locator('.conversation-picker [role="option"]');

const target = (page: Page) => page.locator('.review-comment-target');

const mainContent = (page: Page) => page.locator('.cm-content').first();

const addComment = async (page: Page, typed: string, note: string) => {
  await keys(page, typed);
  await typeInBox(page, note);
  await pressBoxButton(page, 'Add to next message');
  await expect(chips(page)).toHaveCount(1);
};

test('gC opens the box under its lines, and saving leaves a card and a chip', async ({
  page,
  openCode,
}) => {
  await openCode();
  await keys(page, 'gCj');
  await typeInBox(page, 'why both of these?');

  await expect(lineBeforeBox(page)).toHaveText('const second = 2;');
  await expect(boxLabel(page)).toContainText('src/app.ts:1-2');
  // What's typed stays in the box, with Vim and the leader keys out of it.
  expect(await line(page, 0).textContent()).toBe('const first = 1;');

  await pressBoxButton(page, 'Add to next message');
  await expect(chips(page)).toHaveText(['app.ts:1-2 · why both of these?']);
  await expect(cards(page).first()).toContainText('why both of these?');

  // Back in the file, its keys work, and the card stays with its line.
  await keys(page, 'ggOabove');
  await page.keyboard.press('Escape');
  await expect(line(page, 0)).toHaveText('above');
});

test('the box has Vim keys, and Esc in normal mode closes it and goes back to the file', async ({
  page,
  openCode,
}) => {
  await openCode();
  await ex(page, 'comment');
  await typeInBox(page, 'hello there world');
  await expect(boxMode(page)).toHaveAttribute('data-vim', 'insert');
  expect(await boxText(page)).toBe('hello there world');

  await page.keyboard.press('Escape');
  await expect(boxMode(page)).toHaveAttribute('data-vim', 'normal');

  await keys(page, '0wdw');
  await expect.poll(() => boxText(page)).toBe('hello world');
  await keys(page, 'u');
  await expect.poll(() => boxText(page)).toBe('hello there world');
  await keys(page, 'Aagain');
  await expect.poll(() => boxText(page)).toBe('hello there worldagain');
  await expect(boxMode(page)).toHaveAttribute('data-vim', 'insert');
  await page.keyboard.press('Escape');
  await expect(boxMode(page)).toHaveAttribute('data-vim', 'normal');

  // Esc doesn't throw away what's written, and Cancel does.
  await page.keyboard.press('Escape');
  await drawn(page);
  await expect(commentBox(page)).toHaveCount(1);
  await pressBoxButton(page, 'Cancel');
  await expect(commentBox(page)).toHaveCount(0);
  await expect(chips(page)).toHaveCount(0);
  expect(await status(page).textContent()).toContain('NORMAL');
  await keys(page, 'j');
  await expect(status(page)).toContainText('Ln 2');
});

test('Esc closes a box with nothing written in it', async ({ page, openCode }) => {
  await openCode();
  await keys(page, 'gCl');
  await boxFocused(page);
  await page.keyboard.press('Escape');
  await expect(boxMode(page)).toHaveAttribute('data-vim', 'normal');
  await page.keyboard.press('Escape');
  await expect(commentBox(page)).toHaveCount(0);
});

test('Enter in the box’s normal mode doesn’t send a half-written comment', async ({
  page,
  openCode,
}) => {
  await openCode();
  await keys(page, 'gCl');
  await typeInBox(page, 'half writ');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await drawn(page);
  await expect(commentBox(page)).toHaveCount(1);
  await expect(chips(page)).toHaveCount(0);
});

test('a yank on a commented line keeps the comment', async ({ page, openCode }) => {
  await openCode();
  await addComment(page, 'gCl', 'my words');
  await keys(page, 'yy');
  await expect(chips(page)).toHaveText(['app.ts:1 · my words', 'src/app.ts:1']);
});

test('yanks make room before comments do', async ({ page, openCode }) => {
  await openCode();
  await addComment(page, 'gCl', 'stays');

  for (const word of ['0yl', ...Array.from({ length: 11 }, () => 'lyl')]) await keys(page, word);

  // A yank of what's already waiting moves it to the end, and blanks aren't kept, so the line's
  // eight letters come to nine chips with the comment.
  await expect(chips(page)).toHaveCount(9);
  await drawn(page);
  await expect(chips(page).first()).toHaveText('app.ts:1 · stays');
});

test('opening another comment keeps the one being written', async ({ page, openCode }) => {
  await openCode();
  await keys(page, 'gCl');
  await typeInBox(page, 'still writing');
  await lineNumber(page, '3').click();
  await drawn(page);
  expect(await boxText(page)).toBe('still writing');
  await expect(boxLabel(page)).toContainText('src/app.ts:1');
});

test('a new line after a comment’s line doesn’t move the comment', async ({ page, openCode }) => {
  await openCode();
  await addComment(page, 'gCl', 'this line');
  await keys(page, 'onew');
  await page.keyboard.press('Escape');
  await expect(status(page)).toContainText('Unsaved');
  await drawn(page);
  await expect(chips(page)).toHaveText(['app.ts:1 · this line']);
});

test('deleting a commented line keeps a comment that makes sense', async ({ page, openCode }) => {
  await openCode();
  await addComment(page, '2GgCl', 'on two');
  await keys(page, 'ggdddd');
  await expect(status(page)).toContainText('Unsaved');
  await drawn(page);
  await expect(chips(page)).toHaveText(['app.ts:1 · on two']);
  await expect(cards(page)).toHaveCount(1);
});

test(':comment with a note adds it straight away, and :ask with none opens the box', async ({
  page,
  openCode,
}) => {
  const { asks } = await openCode();

  await ex(page, 'comment look here');
  await expect(chips(page)).toHaveText(['app.ts:1 · look here']);

  await keys(page, 'j');
  await ex(page, 'ask');
  await typeInBox(page, 'and why this?');
  await pressBoxButton(page, 'Send now');
  await expect.poll(() => asks.length).toBe(1);
  expect(asks[0]?.startsWith('## Code review')).toBe(true);
  expect(asks[0]).toContain('and why this?');
  expect(asks[0]).toContain('look here');
  expect(asks[0]).toContain('`src/app.ts:2`');
  await expect(chips(page)).toHaveCount(0);
});

// React walks a focused contenteditable on every commit, which React Aria's collections break.
test('the file still works with focus back in it while the box is open', async ({
  page,
  openCode,
}) => {
  await openCode();
  await ex(page, 'comment');
  await typeInBox(page, 'still here');
  await page.evaluate('window.twoConversations()');
  await mainContent(page).focus();
  await keys(page, 'j');
  await expect(status(page)).toContainText('Ln 2');
  expect(await boxText(page)).toBe('still here');
});

test('clicking a line number opens the box on that line', async ({ page, openCode }) => {
  await openCode();
  await lineNumber(page, '3').click();
  await typeInBox(page, 'hi');
  await expect(boxLabel(page)).toContainText('src/app.ts:3');
});

test('typing :ask shows where it will go, and other commands don’t', async ({ page, openCode }) => {
  await openCode();
  await page.keyboard.type(':w');
  await expect(page.locator('[data-vim-prompt]')).toBeAttached();
  expect((await prompted(page).allTextContents()).join('')).toBe('');
  await page.keyboard.press('Escape');

  await page.keyboard.type(':ask why');
  await expect(prompted(page)).toHaveText('to Fix the thing');
  await page.keyboard.press('Escape');

  await keys(page, 'Vj');
  await page.keyboard.type(':ask why');
  await expect(prompted(page)).toHaveText('to Fix the thing');
  await page.keyboard.press('Escape');
});

test('with one conversation the box picks it, and offers a new side chat instead', async ({
  page,
  openCode,
}) => {
  const { asks, started } = await openCode();

  await keys(page, 'gCj');
  await typeInBox(page, 'hi');
  await expect(target(page)).toHaveText('Send toFix the thing');
  await page.locator('.conversation-select button').click();
  await expect(options(page)).toHaveText(['Fix the thing', 'New side chat']);
  await options(page).getByText('New side chat', { exact: true }).click();
  await expect(target(page)).toHaveText('Send toNew side chat');
  await pressBoxButton(page, 'Send now');
  await expect.poll(() => started.length).toBe(1);
  expect(started[0]?.content.startsWith('hi')).toBe(true);
  expect(asks).toEqual([]);
});

test('with two the box picks the first, and sends to the one chosen', async ({
  page,
  openCode,
}) => {
  const { asks, askedOf } = await openCode();

  await page.evaluate('window.twoConversations()');
  await keys(page, 'gCj');
  await typeInBox(page, 'which one?');
  await page.locator('.conversation-select button').click();
  await expect(options(page)).toHaveCount(3);
  await options(page).filter({ hasText: 'And the other' }).click();
  await expect(target(page)).toContainText('And the other');
  await pressBoxButton(page, 'Send now');
  await expect.poll(() => asks.length).toBe(1);
  expect(askedOf).toEqual(['DEMO-2']);
  await expect(status(page)).toContainText('Asked in And the other');

  // The next question goes to the same place.
  await ex(page, 'ask and again?');
  await expect.poll(() => asks.length).toBe(2);
  expect(askedOf[1]).toBe('DEMO-2');
});

test('with none, :ask opens the box with the question, which can start a chat', async ({
  page,
  openCode,
}) => {
  const { asks, started } = await openCode();

  await page.evaluate('window.noConversations()');
  await page.keyboard.type(':ask');
  await expect(page.locator('[data-vim-prompt]')).toBeAttached();
  await page.keyboard.type(' why this?');
  await expect(prompted(page)).toContainText('No conversation yet');
  await page.keyboard.press('Enter');
  await boxFocused(page);
  expect(await boxText(page)).toBe('why this?');
  expect(asks).toEqual([]);

  await pressBoxButton(page, 'Send now');
  await expect.poll(() => started.length).toBe(1);
  expect(started[0]?.folder).toBe('/repo');
  expect(started[0]?.content.startsWith('why this?')).toBe(true);
  expect(started[0]?.content).toContain('`src/app.ts:1`');
  await expect(status(page)).toContainText('Started a chat: A new chat');
  await expect(chips(page)).toHaveCount(0);
});

test('Space lists what it can do in a file, and runs it', async ({ page, openCode }) => {
  const { saves } = await openCode();

  await page.keyboard.press(' ');
  await expect.poll(() => whichKey(page).allTextContents()).toContain('f');

  expect(await whichKey(page).allTextContents()).toEqual(
    expect.arrayContaining(['f', 's', 'x', 'u', 'c', 'C', 'D', 'k', ']', '[', 'E']),
  );

  await page.keyboard.press('i');
  await expect(whichKey(page)).toHaveCount(0);
  await page.keyboard.press('Escape');

  await keys(page, 'x');
  await keys(page, ' fs');
  await expect.poll(() => saves.length).toBe(1);
});

test('Space in visual mode comments on the selection instead of changing it', async ({
  page,
  openCode,
}) => {
  await openCode();
  await keys(page, 'vj cc');
  await typeInBox(page, 'both');

  await expect(boxLabel(page)).toContainText('src/app.ts:1-2');
  expect(await line(page, 0).textContent()).toBe('const first = 1;');
  expect(await status(page).textContent()).not.toContain('VISUAL');
});

test('a comment previews its Markdown and goes back to what was written', async ({
  page,
  openCode,
}) => {
  await openCode();

  const pressTab = (name: string) =>
    page
      .locator('.file-editor-comment .markdown-editor-tab')
      .getByText(name, { exact: true })
      .click();

  await keys(page, 'gCl');
  await typeInBox(page, 'some **bold**');
  await pressTab('Preview');
  await expect(page.locator('.file-editor-comment .markdown-editor-preview strong')).toHaveText(
    'bold',
  );
  await pressTab('Write');
  await expect.poll(() => boxText(page)).toBe('some **bold**');
});

test('dragging over line numbers comments on those lines', async ({ page, openCode }) => {
  await openCode();

  const centerOf = async (number: string) => {
    const box = await lineNumber(page, number).boundingBox();

    return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
  };

  const drags = page.locator('.cm-comment-drag');
  const [from, to] = await Promise.all([centerOf('1'), centerOf('2')]);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y);
  await expect(drags).toHaveCount(2);
  await page.mouse.up();
  await expect(boxLabel(page)).toContainText('src/app.ts:1-2');
  // The lines stay lit while the box is open, as in a diff, and go out when it closes.
  await expect(drags).toHaveCount(2);
  await pressBoxButton(page, 'Cancel');
  await expect(drags).toHaveCount(0);
});

test.describe('by touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  const centerOf = async (page: Page, number: string) => {
    const box = await lineNumber(page, number).boundingBox();

    return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
  };

  const LONG = Array.from({ length: 200 }, (_, index) => `const line${index + 1} = 1;`).join('\n');

  test('a finger down a line number shows its plus, and dragging comments on the lines', async ({
    page,
    openCode,
  }) => {
    await openCode({ search: `?text=${encodeURIComponent(LONG)}` });

    const [from, to, session] = await Promise.all([
      centerOf(page, '2'),
      centerOf(page, '5'),
      page.context().newCDPSession(page),
    ]);

    const touched = page.locator('.cm-lineNumbers .cm-comment-drag-touched');

    const scrolled = () =>
      page
        .locator('.cm-scroller')
        .first()
        .evaluate((scroller) => scroller.scrollTop);

    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    await expect(touched).toHaveText('2');
    expect(await touched.evaluate((number) => getComputedStyle(number, '::after').content)).toBe(
      '"+"',
    );

    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] });
    await expect(touched).toHaveText('5');
    await expect(page.locator('.cm-comment-drag')).toHaveCount(4);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await session.detach();

    await expect(boxLabel(page)).toContainText('src/app.ts:2-5');
    await expect(touched).toHaveCount(0);
    // The numbers held the finger, so the code didn't scroll under it.
    expect(await scrolled()).toBe(0);
  });

  test('a tap on a line number opens one box on its line', async ({ page, openCode }) => {
    await openCode();

    const { x, y } = await centerOf(page, '2');

    await page.touchscreen.tap(x, y);
    await expect(boxLabel(page)).toContainText('src/app.ts:2');
    await drawn(page);
    await expect(commentBox(page)).toHaveCount(1);
    await expect(page.getByText('Finish or cancel this comment first')).toHaveCount(0);
  });

  test('a finger on the code scrolls it, without picking lines', async ({ page, openCode }) => {
    await openCode({ search: `?text=${encodeURIComponent(LONG)}` });

    const code = await page.locator('.cm-content').boundingBox();
    const x = (code?.x ?? 0) + 120;

    await moveTouches(page, [{ from: { x, y: 600 }, to: { x, y: 200 } }]);
    await expect
      .poll(() =>
        page
          .locator('.cm-scroller')
          .first()
          .evaluate((scroller) => scroller.scrollTop),
      )
      .toBeGreaterThan(100);
    await expect(page.locator('.cm-comment-drag')).toHaveCount(0);
    await expect(commentBox(page)).toHaveCount(0);
  });
});
