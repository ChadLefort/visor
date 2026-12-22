import { afterEach, expect, test } from 'bun:test';

import { API_PATHS } from '@visor/shared/api/api-paths';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const NOTICE = { title: 'Something else', body: '', path: '/chat/chat-2', tag: 'chat-2' };

const finished = (at: number) =>
  dashboardFixture({
    chats: [
      {
        ...chatTicket,
        completion: { id: 'reply-1', at: new Date(at).toISOString() },
        unseenCompletion: true,
      },
    ],
  });

const READ = { key: chatTicket.key, completion: 'reply-1' };

const open = async (dashboard = dashboardFixture()) => {
  chat = await openChat(conversationFixture(), undefined, dashboard);
  await chat.sees('Reply to Visor...');

  return chat;
};

const replyLands = async ({ showDashboard, tell, sees }: Awaited<ReturnType<typeof open>>) => {
  showDashboard(finished(Date.now() + 60_000));
  await sees('1 needs you');
  tell('notice', NOTICE);
  await sees(NOTICE.title);
};

test('a reply counts as read after a key press, in a terminal that never reports focus', async () => {
  const driver = await open();

  await replyLands(driver);
  expect(driver.wasPosted(API_PATHS.seen)).toBe(false);
  await driver.press('k', { ctrl: true });
  expect(await driver.posted(API_PATHS.seen)).toEqual(READ);
});

test('a click counts too', async () => {
  const driver = await open();

  await replyLands(driver);
  await driver.click('The redirect drops the path.');
  expect(await driver.posted(API_PATHS.seen)).toEqual(READ);
});

test('opening a chat reads what it finished before', async () => {
  const { posted } = await open(finished(Date.now() - 60_000));

  expect(await posted(API_PATHS.seen)).toEqual(READ);
});

test('with focus reported, a reply is read as it lands in front, and on coming back', async () => {
  const driver = await open();

  await driver.look('blur');
  await replyLands(driver);
  expect(driver.wasPosted(API_PATHS.seen)).toBe(false);
  await driver.look('focus');
  expect(await driver.posted(API_PATHS.seen)).toEqual(READ);
});

test('a first report of lost focus means the reply landed in front', async () => {
  const driver = await open();

  await replyLands(driver);
  expect(driver.wasPosted(API_PATHS.seen)).toBe(false);
  await driver.look('blur');
  expect(await driver.posted(API_PATHS.seen)).toEqual(READ);
});
