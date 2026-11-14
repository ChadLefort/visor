// In a real browser: comments become cards and chips, and Explain and Fix go to the agent.
import type { Page } from '@playwright/test';
import {
  menuItems,
  openMenu,
  pickFromMenu,
  status,
} from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';
import { hideCommentIds } from '@visor/shared/code/comment-ids';

import {
  boxFocused,
  boxLabel,
  boxText,
  cards,
  chips,
  ex,
  expect,
  keys,
  lineNumber,
  pressBoxButton,
  test,
  typeInBox,
} from './code-editor-page.fixture';

const pressCardButton = (page: Page, name: string) =>
  page.locator('.cm-content .review-comment button', { hasText: name }).click();

const article = (page: Page) => page.locator('.file-editor-comment .review-comment');

const card = (page: Page) =>
  article(page).evaluate((found) => ({
    label: found.getAttribute('aria-label'),
    status: found.querySelector('.review-comment-status')?.textContent,
    resolved: found.classList.contains('review-comment-resolved'),
    buttons: [...found.querySelectorAll('button')].map((button) => button.textContent.trim()),
    replies: [...found.querySelectorAll('.review-comment-reply')].map((reply) => reply.textContent),
  }));

const cardStatus = (page: Page) => article(page).locator('.review-comment-status');

const showOnConversation = (page: Page, fields: unknown) =>
  page.evaluate(`window.withComments(${JSON.stringify(fields)})`);

const AGENT_COMMENT = {
  id: 'c-1',
  path: 'src/app.ts',
  line: 1,
  endLine: 2,
  text: 'This looks off.',
  at: '2026-01-01T00:00:00.000Z',
};

const neighbour = (page: Page, axis: 'following' | 'preceding') =>
  page.locator('.file-editor-comment').locator(`xpath=${axis}-sibling::*[1]`);

// Written into a new box and added to the next message.
const addComment = async (page: Page, typed: string, note: string) => {
  await keys(page, typed);
  await typeInBox(page, note);
  await pressBoxButton(page, 'Add to next message');
};

test('gCag comments on the whole file: just its path, above its first line', async ({
  page,
  openCode,
}) => {
  const { asks } = await openCode();

  await keys(page, 'gCag');
  await typeInBox(page, 'too much here');

  await expect(boxLabel(page)).toHaveText('Comment on src/app.ts');
  await expect(neighbour(page, 'following')).toHaveText('const first = 1;');

  await pressBoxButton(page, 'Add to next message');
  await expect(chips(page)).toHaveText(['app.ts · too much here']);
  await expect(cards(page)).toHaveCount(1);

  await ex(page, 'ask thoughts?');
  await expect.poll(() => asks.length).toBe(1);
  expect(hideCommentIds(asks[0] ?? '')).toContain(
    '### 1. `src/app.ts` (whole file)\n\ntoo much here',
  );
  expect(asks[0]?.split('## Code review')[1]?.split('`src/app.ts:1`')[0]).not.toContain(
    'const first',
  );
});

test('the status line’s button comments on the whole file too', async ({ page, openCode }) => {
  await openCode();
  await page.locator('[aria-label="Comment on this file"]').click();
  await typeInBox(page, 'hi');
  await expect(boxLabel(page)).toHaveText('Comment on src/app.ts');
});

test('a sent comment stays as a card saying where it went, until it’s dismissed', async ({
  page,
  openCode,
}) => {
  const { asks } = await openCode();

  await keys(page, 'jgCj');
  await typeInBox(page, 'look at these');
  await pressBoxButton(page, 'Send now');
  await expect.poll(() => asks.length).toBe(1);
  expect(asks[0]).toContain('### 1. `src/app.ts:2-3`');
  expect(asks[0]).toContain('look at these');

  await expect(cards(page).first()).toContainText('Sent to');
  expect(await cards(page).first().textContent()).toContain('Sent to Fix the thing');
  expect(await cards(page).first().textContent()).toContain('look at these');
  expect(await cards(page).first().textContent()).not.toContain('Edit');
  await expect(chips(page)).toHaveCount(0);

  await pressCardButton(page, 'Dismiss');
  await expect(cards(page)).toHaveCount(0);
});

test('a comment’s chip and card follow its line through edits above it', async ({
  page,
  openCode,
}) => {
  await openCode();
  await addComment(page, '2GgCj', 'these two');
  await expect(chips(page)).toHaveText(['app.ts:2-3 · these two']);

  await keys(page, 'ggOabove');
  await page.keyboard.press('Escape');
  await expect(chips(page)).toHaveText(['app.ts:3-4 · these two']);
  await expect(cards(page).first()).toContainText('src/app.ts:3-4');

  await keys(page, 'u');
  await expect(chips(page)).toHaveText(['app.ts:2-3 · these two']);
});

test('a comment on a blank line isn’t lost', async ({ page, openCode }) => {
  await openCode();
  await keys(page, 'Go');
  await page.keyboard.press('Escape');
  await addComment(page, 'gCl', 'add something');
  await expect(chips(page)).toHaveCount(1);
});

test('line numbers stay beside their lines below a card', async ({ page, openCode }) => {
  await openCode();
  await addComment(page, 'gCl', 'a card here');
  await expect(chips(page)).toHaveCount(1);

  // The third line is below the card, so its number only lines up once the card's been measured.
  await expect
    .poll(async () => {
      const lineTop = (await page.locator('.cm-line').nth(2).boundingBox())?.y ?? 0;
      const numberTop = (await lineNumber(page, '3').boundingBox())?.y ?? Infinity;

      return Math.abs(Math.round(lineTop) - Math.round(numberTop));
    })
    .toBeLessThanOrEqual(2);
});

test('j and k move one line at a time past a comment’s card', async ({ page, openCode }) => {
  await openCode();
  await addComment(page, 'gCl', 'a card here');
  await expect(chips(page)).toHaveCount(1);

  // The status shows the position again once a move clears the message.
  await keys(page, 'j');
  await expect(status(page)).toContainText('Ln 2');
  await keys(page, 'j');
  await expect(status(page)).toContainText('Ln 3');
  await keys(page, 'kk');
  await expect(status(page)).toContainText('Ln 1');
  await expect(cards(page)).toHaveCount(1);
});

test('a failed start keeps the comment as written, not just its lines', async ({
  page,
  openCode,
}) => {
  const { failChats } = await openCode();

  await page.evaluate('window.noConversations()');
  failChats();
  await keys(page, 'gCl');
  await typeInBox(page, 'keep these words');
  await pressBoxButton(page, 'Send now');
  await expect(status(page)).toContainText('waiting as a chip');
  await expect(chips(page)).toHaveText(['app.ts:1 · keep these words']);
});

test('comments waiting and sent survive a reload', async ({ page, openCode }) => {
  await openCode();
  await keys(page, 'gCl');
  await typeInBox(page, 'sent one');
  await pressBoxButton(page, 'Send now');
  await expect(cards(page).first()).toContainText('Sent to');
  await keys(page, 'j');
  await addComment(page, 'gCl', 'waiting one');
  await expect(chips(page)).toHaveCount(1);

  await page.reload();
  await expect(cards(page)).toHaveCount(2);
  await expect(chips(page)).toHaveText(['app.ts:2 · waiting one']);
  await expect(cards(page).filter({ hasText: 'Sent to Fix the thing' })).toHaveCount(1);
});

test('Space a e explains the name under the cursor, with its line', async ({ page, openCode }) => {
  const { asks, askedOf } = await openCode();

  await keys(page, 'w ae');
  await expect.poll(() => asks.length).toBe(1);

  expect(asks[0]?.startsWith('Explain `first`.')).toBe(true);
  expect(asks[0]).toContain('`src/app.ts:1`\n```ts\nconst first = 1;\n```');
  expect(askedOf).toEqual(['DEMO-1']);
  await expect(chips(page)).toHaveCount(0);
});

test('Space a f in visual mode fixes the selection, and leaves visual mode', async ({
  page,
  openCode,
}) => {
  const { asks } = await openCode();

  await keys(page, 'Vj af');
  await expect.poll(() => asks.length).toBe(1);

  expect(asks[0]?.startsWith('Fix what’s wrong with this code.')).toBe(true);
  expect(asks[0]).toContain('`src/app.ts:1-2`');
  expect(await status(page).textContent()).not.toContain('V-LINE');
});

test('with no conversation here, Explain this opens the box to start a chat', async ({
  page,
  openCode,
}) => {
  const { asks, started } = await openCode();

  await page.evaluate('window.noConversations()');
  await keys(page, 'w ae');
  await boxFocused(page);
  expect(await boxText(page)).toBe('Explain `first`.');
  expect(asks).toEqual([]);

  await pressBoxButton(page, 'Send now');
  await expect.poll(() => started.length).toBe(1);
  expect(started[0]?.content.startsWith('Explain `first`.')).toBe(true);
  expect(started[0]?.content).toContain('`src/app.ts:1`');
});

test('the menu’s Explain this and Fix this send too', async ({ page, openCode }) => {
  const { asks } = await openCode();

  await openMenu(page, 1);
  await pickFromMenu(page, 'Explain this');
  await expect.poll(() => asks.length).toBe(1);
  expect(asks[0]).toContain('`src/app.ts:2`');

  await openMenu(page, 2);
  await pickFromMenu(page, 'Fix this');
  await expect.poll(() => asks.length).toBe(2);
  expect(asks[1]?.startsWith('Fix what’s wrong with')).toBe(true);
  expect(asks[1]).toContain('`src/app.ts:3`');
});

test('read-only: Explain this and Fix this stay, since the agent does the editing', async ({
  page,
  openCode,
}) => {
  const { asks } = await openCode({ search: '?read-only' });

  await keys(page, 'w af');
  await expect.poll(() => asks.length).toBe(1);
  expect(asks[0]?.startsWith('Fix what’s wrong with `first`.')).toBe(true);

  await openMenu(page, 1);
  expect(await menuItems(page).allTextContents()).toEqual(
    expect.arrayContaining(['Explain this', 'Fix this']),
  );
});

test('a sent comment reads as resolved once its conversation says so, until dismissed', async ({
  page,
  openCode,
}) => {
  const { asks } = await openCode();

  await keys(page, 'gCl');
  await typeInBox(page, 'why one');
  await pressBoxButton(page, 'Send now');
  await expect.poll(() => asks.length).toBe(1);
  await expect(cardStatus(page)).toHaveText('Sent to Fix the thing');

  const id = /<!-- comment: ([\w-]+) -->/.exec(asks[0] ?? '')?.[1];

  expect(id).toBeTruthy();

  // Another conversation resolving the same id isn't this one's.
  await showOnConversation(page, {
    resolvedComments: [{ id: 'other', reason: 'no', at: '2026-01-01T00:00:00.000Z' }],
  });
  expect((await card(page)).resolved).toBe(false);

  await showOnConversation(page, {
    resolvedComments: [{ id, reason: 'changed it', at: '2026-01-01T00:00:00.000Z' }],
  });
  await expect(article(page)).toHaveClass(/\breview-comment-resolved\b/);
  await expect(cardStatus(page)).toHaveText('Resolved: changed it');

  await pressBoxButton(page, 'Dismiss');
  await expect(article(page)).toHaveCount(0);
});

test('the agent’s comment shows on its lines, and can be resolved or dismissed', async ({
  page,
  openCode,
}) => {
  const { commentChanges } = await openCode();

  await showOnConversation(page, { agentComments: [AGENT_COMMENT] });
  await expect(article(page)).toBeAttached();

  expect(await card(page)).toMatchObject({
    label: 'Visor’s comment on src/app.ts:1-2',
    resolved: false,
    buttons: ['Reply', 'Conversation', 'Resolve', 'Dismiss'],
  });
  // Under its last line.
  await expect(neighbour(page, 'preceding')).toHaveText('const second = 2;');

  await pressBoxButton(page, 'Resolve');
  await expect.poll(() => commentChanges.length).toBe(1);
  expect(commentChanges[0]).toEqual({ action: 'resolve', id: 'c-1' });

  await showOnConversation(page, {
    agentComments: [AGENT_COMMENT],
    resolvedComments: [{ id: 'c-1', at: '2026-01-01T00:00:00.000Z' }],
  });
  await expect(article(page)).toHaveClass(/\breview-comment-resolved\b/);
  expect(await card(page)).toMatchObject({ status: 'Resolved', buttons: ['Dismiss'] });

  await pressBoxButton(page, 'Dismiss');
  await expect.poll(() => commentChanges.length).toBe(2);
  expect(commentChanges[1]).toEqual({ action: 'dismiss', id: 'c-1' });
});

test('a reply to the agent’s comment waits as a chip, then names its thread and shows in it', async ({
  page,
  openCode,
}) => {
  const { asks } = await openCode();

  await showOnConversation(page, {
    agentComments: [AGENT_COMMENT],
    commentReplies: [{ id: 'r1', to: 'c-1', text: 'Also this.', at: '2026-01-01T00:00:00.000Z' }],
  });
  await expect(article(page).locator('.review-comment-reply')).toHaveText(['VisorAlso this.']);

  await pressBoxButton(page, 'Reply');
  await expect(page.locator('.file-editor-comment .cm-content')).toBeFocused();
  await page.keyboard.type('leave it');
  await pressBoxButton(page, 'Add to next message');
  await expect(chips(page)).toHaveText(['app.ts:2 · leave it']);

  await page.evaluate('window.sendWaiting()');
  await expect.poll(() => asks.length).toBe(1);
  expect(asks[0]).toContain('replying to “This looks off.”\n<!-- comment: c-1 -->');
  await expect(article(page).locator('.review-comment-reply')).toHaveCount(2);
  await expect(article(page).locator('.review-comment-reply').nth(1)).toContainText('leave it');
});
