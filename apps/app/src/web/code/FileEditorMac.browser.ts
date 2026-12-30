import type { Page } from '@playwright/test';
import {
  menuItems,
  openMenu,
  pickFromMenu,
} from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';

import {
  boxText,
  cards,
  commentBox,
  drawn,
  expect,
  keys,
  lineBeforeBox,
  pressBoxButton,
  test,
  typeInBox,
} from './code-editor-page.fixture';

const MAC = { search: '?phone&mac' };

const toApp = (page: Page) =>
  page.evaluate(() => (window as unknown as { toPhone: { type: string }[] }).toPhone);

test('in the Mac app the box opens under the lines, sends to one chat, and leaves a card there', async ({
  page,
  openCode,
}) => {
  const { asks, askedOf } = await openCode(MAC);

  await page.evaluate('twoConversations()');
  await page.locator('.cm-line').first().click();
  await keys(page, 'gCj');
  await expect(lineBeforeBox(page)).toHaveText('const second = 2;');
  await typeInBox(page, 'Why two?');
  await expect(commentBox(page).locator('.review-comment-actions button')).toHaveText([
    /Fix the thing/,
    'Cancel',
    'Send',
  ]);

  const picker = commentBox(page).getByRole('button', { name: /^Send to/ });

  await picker.click();
  await expect(page.getByRole('option')).toHaveText([
    'Fix the thing',
    'And the other',
    'A new chat',
  ]);
  await page.getByRole('option', { name: 'And the other' }).click();
  await expect(picker).toBeFocused();
  await page.keyboard.press('ControlOrMeta+Enter');

  await expect(commentBox(page)).toHaveCount(0);
  await expect(cards(page)).toContainText('Why two?');
  await expect(cards(page)).toContainText('Sent to And the other');
  await expect(page.locator('.file-editor-surface .cm-content').first()).toBeFocused();
  expect(askedOf).toEqual(['DEMO-2']);
  expect(asks[0]).toContain('src/app.ts:1-2');
  expect((await toApp(page)).map(({ type }) => type)).not.toContain('compose');
});

test('in the Mac app a comment can start a new chat', async ({ page, openCode }) => {
  const { started } = await openCode(MAC);

  await page.evaluate('noConversations()');
  await page.locator('.cm-line').first().click();
  await keys(page, 'gCag');
  await typeInBox(page, 'Split this file');
  await expect(commentBox(page)).toContainText('A new chat');
  await page.keyboard.press('ControlOrMeta+Enter');

  await expect(cards(page)).toContainText('Sent to A new chat');
  expect(started).toEqual([
    { content: expect.stringContaining('Split this file'), folder: '/repo' },
  ]);
});

test('in the Mac app a comment keeps the chat picked for it when its file is left and opened again', async ({
  page,
  openCode,
}) => {
  await openCode(MAC);
  await page.evaluate('twoConversations()');
  await page.locator('.cm-line').first().click();
  await keys(page, 'gCC');
  await typeInBox(page, 'Split this file');

  const picker = commentBox(page).getByRole('button', { name: /^Send to/ });

  await picker.click();
  await page.getByRole('option', { name: 'A new chat' }).click();
  await expect(picker).toHaveText('A new chat');

  await page.evaluate('showFile("src/other.ts")');
  await expect(commentBox(page)).toHaveCount(0);
  await page.evaluate('showFile("src/app.ts")');
  await expect(picker).toHaveText('A new chat');
  expect(await boxText(page)).toBe('Split this file');
});

test('in the Mac app a failed send keeps the box and what was written', async ({
  page,
  openCode,
}) => {
  const { failAsks } = await openCode(MAC);

  failAsks();
  await page.locator('.cm-line').first().click();
  await keys(page, 'gCC');
  await typeInBox(page, 'Keep me');
  await pressBoxButton(page, 'Send');

  await expect(commentBox(page).getByRole('alert')).toHaveText('The agent is away');
  expect(await boxText(page)).toBe('Keep me');
  await expect(cards(page)).toHaveCount(0);
});

test('in the Mac app a comment being sent stays locked when its file is left and opened again', async ({
  page,
  openCode,
}) => {
  const { asks, holdAsks } = await openCode(MAC);
  const answer = holdAsks();

  await page.locator('.cm-line').first().click();
  await keys(page, 'gCC');
  await typeInBox(page, 'Just once');
  await pressBoxButton(page, 'Send');
  await expect.poll(() => asks.length).toBe(1);

  await page.evaluate('showFile("src/other.ts")');
  await expect(commentBox(page)).toHaveCount(0);
  await page.evaluate('showFile("src/app.ts")');
  await expect(commentBox(page).getByRole('button', { name: 'Send', exact: true })).toBeDisabled();

  await page.evaluate('showFile("src/other.ts")');
  answer();
  await expect(cards(page)).toHaveCount(0);
  await page.evaluate('showFile("src/app.ts")');
  await expect(cards(page)).toContainText('Just once');
  await expect(commentBox(page)).toHaveCount(0);
  expect(asks).toHaveLength(1);
});

test('in the Mac app an agent’s comment is a card that takes a reply', async ({
  page,
  openCode,
}) => {
  const { asks } = await openCode(MAC);

  const agentComments = [
    { id: 'c-1', path: 'src/app.ts', line: 1, endLine: 1, text: 'This looks off.', at: '' },
  ];

  await page.evaluate(`withComments(${JSON.stringify({ agentComments })})`);
  await expect(cards(page)).toContainText('This looks off.');
  await expect(cards(page)).toContainText('From Fix the thing');
  await expect(cards(page).getByRole('button')).toHaveText(['Reply', 'Resolve', 'Dismiss']);
  await cards(page).getByRole('button', { name: 'Reply' }).click();
  await typeInBox(page, 'Fixed it');
  await pressBoxButton(page, 'Send reply');

  await expect(cards(page).getByRole('list', { name: 'Replies' })).toContainText('Fixed it');
  await expect(commentBox(page)).toHaveCount(0);
  expect(asks[0]).toContain('replying to “This looks off.”');
});

test('the Mac app’s menu starts with Comment, on the lines selected or the one clicked', async ({
  page,
  openCode,
}) => {
  await openCode(MAC);
  await openMenu(page, 2);
  expect((await menuItems(page).allTextContents()).slice(0, 3)).toEqual([
    expect.stringContaining('Comment on this line'),
    expect.stringContaining('Explain this'),
    expect.stringContaining('Fix this'),
  ]);
  await pickFromMenu(page, 'Comment on this line');
  await expect(lineBeforeBox(page)).toHaveText('const third = 3;');
  await typeInBox(page, 'x');
  await drawn(page);
  await pressBoxButton(page, 'Cancel');

  await page.locator('.cm-line').first().click();
  await keys(page, 'Vj');
  await openMenu(page, 0);
  await pickFromMenu(page, 'Comment on lines 1-2');
  await expect(lineBeforeBox(page)).toHaveText('const second = 2;');
});
