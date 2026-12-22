import { afterEach, expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';

import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const other = (key: string, summary: string, extra: Partial<Ticket> = {}): Ticket => ({
  ...chatTicket,
  key,
  summary,
  ...extra,
});

const CHATS = [
  chatTicket,
  other('chat-2', 'Speed it up'),
  other('chat-3', 'Paint the door'),
  other('chat-4', 'Hang the door'),
];

const open = async (dashboard: Partial<Dashboard> = {}, answers?: Record<string, unknown>) => {
  chat = await openChat(
    conversationFixture(),
    answers,
    dashboardFixture({ chats: CHATS, ...dashboard }),
  );
  await chat.sees('Reply to Visor...');
  await chat.press('e', { ctrl: true });
  await chat.sees('Hang the door');

  return chat;
};

const pickLastTwo = async ({ press, sees }: Awaited<ReturnType<typeof open>>) => {
  await press('G');
  await press('t');
  await press('k');
  await press('t');
  await sees('esc Clear');
};

test('acts on every selected chat, from the menu of any of them', async () => {
  const driver = await open({ pins: [{ kind: 'item', key: 'chat-2' }] });
  const { press, sees, frame, postedAll } = driver;

  await pickLastTwo(driver);
  await press('r');
  await sees('2 chats selected');
  await sees('Remove 2 chats');
  expect(await frame()).not.toContain('Rename');
  await press('p');
  expect(await postedAll('/api/pins', 2)).toEqual([
    { pin: { kind: 'item', key: 'chat-4' }, pinned: true },
    { pin: { kind: 'item', key: 'chat-3' }, pinned: true },
  ]);
  await sees('Pinned 2 chats.');
});

test('the menu of a chat outside the selection drops it', async () => {
  const driver = await open();
  const { press, sees, gone, rightClick } = driver;

  await pickLastTwo(driver);
  await rightClick('Speed it up');
  await sees('Rename');
  await press('ESCAPE');
  await gone('Rename');
  await gone('esc Clear');
});

test('escape clears the selection, and a chat needs company to act together', async () => {
  const driver = await open();
  const { press, sees, gone } = driver;

  await pickLastTwo(driver);
  await press('t');
  await press('j');
  await press('r');
  await sees('Rename');
  await press('ESCAPE');
  await gone('Rename');
  await press('ESCAPE');
  await gone('esc Clear');
});

test('snoozes them all until one time', async () => {
  const driver = await open();
  const { press, sees, postedAll } = driver;

  await pickLastTwo(driver);
  await press('r');
  await press('s');
  await sees('Next workday');
  await press('G');

  for (let row = 0; row < 6; row += 1) await press('ARROW_DOWN');

  await driver.enter();
  await sees('Snooze until then');
  await press('u', { ctrl: true });
  await driver.type('2099-01-05 09:00');
  await sees('Snooze until then');
  await driver.enter();

  const until = new Date('2099-01-05T09:00').toISOString();

  expect(await postedAll('/api/conversations/snooze', 2)).toEqual([
    { key: 'chat-4', until },
    { key: 'chat-3', until },
  ]);
});

test('asks before removing, and keeps the ones that stayed selected with why', async () => {
  const driver = await open({}, { '/api/tickets/chat-4/remove': { ok: true, stayed: [] } });
  const { press, enter, sees, wasPosted, refusePath, posted } = driver;

  refusePath('/api/tickets/chat-3/remove', 'It is busy.');
  await pickLastTwo(driver);
  await press('r');
  await press('x');
  await sees('Remove 2 chats?');
  await sees('Their artifacts are');
  await enter();
  expect(wasPosted('/api/tickets/chat-4/remove')).toBe(false);
  await press('r');
  await press('x');
  await sees('Remove 2 chats?');
  await press('j');
  await enter();
  await posted('/api/tickets/chat-4/remove');
  await sees("1 couldn't be removed: Paint the door (It is busy.)");
  await sees('Remove 1 chats?');
});

test('offers Mark done and the Jira copies only when all of them are tickets', async () => {
  const ticket = (key: string) =>
    other(key, `Work on ${key}`, { source: 'jira', kind: 'coding', status: 'running' });

  const driver = await open({ tickets: [ticket('SHOP-1'), ticket('SHOP-2')] });
  const { press, sees, posted } = driver;

  await pickLastTwo(driver);
  await press('r');
  await sees('Copy ticket keys');
  await sees('Remove 2 tickets');
  await press('a');
  expect(await posted('/api/conversations/archive')).toMatchObject({ archived: true });
});
