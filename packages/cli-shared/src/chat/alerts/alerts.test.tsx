import { afterEach, expect, test } from 'bun:test';

import type { ShownNotice } from '@visor/shared/notifications/push';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const OTHER = { ...chatTicket, key: 'chat-2', summary: 'Speed it up' };

const notice = (key: string, title: string): ShownNotice => ({
  title,
  body: 'Waiting for you',
  path: `/chat/${key}`,
  tag: `${key}:waiting`,
});

const open = async () => {
  chat = await openChat(
    conversationFixture(),
    undefined,
    dashboardFixture({ chats: [chatTicket, OTHER] }),
  );
  await chat.sees('Reply to Visor...');

  return chat;
};

const turnOn = async ({ press, sees, gone }: Awaited<ReturnType<typeof open>>) => {
  await press('k', { ctrl: true });
  await press(' ');
  await sees('Turn on alerts');
  await press('N');
  await gone('Turn on alerts');
};

test('shows a notice in the window, which opens its chat and tells Visor it was read', async () => {
  const driver = await open();
  const { tell, sees, click, gone, posted, show, rung } = driver;

  await turnOn(driver);
  show(conversationFixture({ ticket: OTHER, messages: [] }));
  tell('notice', notice('chat-2', 'Speed it up'));
  await sees('Waiting for you');
  await click('Waiting for you');
  expect(await posted('/api/push/dismissed')).toEqual({ ids: ['chat-2:waiting'] });
  await gone('Waiting for you');
  await gone('The redirect drops the path.');
  expect(rung).toEqual([]);
});

test('says nothing about the chat you are looking at', async () => {
  const { tell, sees, frame } = await open();

  tell('notice', notice('chat-1', 'The open one'));
  tell('notice', notice('chat-2', 'The other one'));
  await sees('The other one');
  expect(await frame()).not.toContain('The open one');
});

test('rings when you are in another window, once alerts are on', async () => {
  const driver = await open();
  const { tell, sees, look, rung, until } = driver;

  await look('blur');
  tell('notice', notice('chat-1', 'Before'));
  await sees('Before');
  expect(rung).toEqual([]);
  await turnOn(driver);
  tell('notice', notice('chat-2', 'After'));
  await until(() => rung.length);
  expect(rung).toEqual([notice('chat-2', 'After')]);
});

test('takes a notice away once it was read elsewhere, and opens the last from the keys', async () => {
  const { tell, sees, gone, press, posted } = await open();

  tell('notice', notice('chat-1', 'Skipped'));
  tell('notice', notice('chat-2', 'First one'));
  tell('notice', notice('chat-3', 'Second one'));
  await sees('Second one');
  tell('withdraw', { ids: ['chat-3:waiting'] });
  await gone('Second one');
  await press('k', { ctrl: true });
  await press(' ');
  await sees('Open the notice');
  await press('v');
  expect(await posted('/api/push/dismissed')).toEqual({ ids: ['chat-2:waiting'] });
});

test('tells Visor which chat is in view only once the terminal reports focus', async () => {
  const { look, lastPosted, until, wasPosted, sees, tell } = await open();

  const viewed = (key?: string) =>
    until(() => {
      const last = lastPosted('/api/push/presence');

      return (
        typeof last === 'object' &&
        last !== null &&
        ('conversation' in last ? last.conversation === key : key === undefined)
      );
    });

  tell('notice', notice('chat-2', 'Something'));
  await sees('Something');
  expect(wasPosted('/api/push/presence')).toBe(false);
  await look('focus');
  await viewed('chat-1');
  await look('blur');
  await viewed();
});

test('says again what is in view when its stream comes back, since Visor forgot it', async () => {
  const { look, reconnectNotices, posted, postedAll } = await open();

  await look('focus');
  await posted('/api/push/presence');
  await reconnectNotices();

  const [first, again] = await postedAll('/api/push/presence', 2);

  expect(again).toEqual(first);
});
