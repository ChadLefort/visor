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

const other = (key: string, summary: string, repository?: string): Ticket => ({
  ...chatTicket,
  key,
  summary,
  repository,
});

const CHATS = [
  chatTicket,
  other('chat-2', 'Speed it up'),
  other('chat-3', 'Paint the door', '/work/blog'),
  other('chat-4', 'Hang the door', '/work/blog'),
];

const PROJECTS = [{ path: '/work/blog', name: 'Blog posts' }];

const open = async (dashboard: Partial<Dashboard> = {}) => {
  chat = await openChat(
    conversationFixture(),
    undefined,
    dashboardFixture({ chats: CHATS, projects: PROJECTS, ...dashboard }),
  );
  await chat.sees('Reply to Visor...');
  await chat.press('e', { ctrl: true });
  await chat.sees('Blog posts  2');

  return chat;
};

test('folds a project from any of its chats, and unfolds it from its name', async () => {
  const { press, enter, sees, gone, click } = await open();

  await press('G');
  await press('h');
  await gone('Hang the door');
  await press('k');
  await press('j');
  await enter();
  await sees('Hang the door');
  await click('Blog posts');
  await gone('Paint the door');
});

test('keeps a project folded for the next window, with the open chat still there', async () => {
  const { press, gone, leave } = await open();

  await press('G');
  await press('h');
  await gone('Hang the door');
  await leave();
  chat = await openChat(
    conversationFixture(),
    undefined,
    dashboardFixture({
      chats: CHATS.map((item) =>
        item.key === chatTicket.key ? { ...item, repository: '/work/blog' } : item,
      ),
      projects: PROJECTS,
    }),
  );
  await chat.sees('Reply to Visor...');
  await chat.press('e', { ctrl: true });
  await chat.sees('Blog posts  3');
  await chat.sees('Fix the login redirect');
  expect(await chat.frame()).not.toContain('Hang the door');
});

test('moves a chat down in its project, and back when Visor refuses', async () => {
  const { press, posted, rowOf, until, refusePath, frame } = await open();
  const above = async () => (await rowOf('Paint the door')) < (await rowOf('Hang the door'));

  expect(await above()).toBe(true);
  refusePath('/api/sections/move', 'Not now.');
  await press('G');
  await press('K');
  expect(await posted('/api/sections/move')).toEqual({
    key: 'chat-4',
    target: 'chat-3',
    place: 'before',
  });
  await until((shown) => shown.includes('Not now.'));
  await frame();
  expect(await above()).toBe(true);
});

test('offers Move up and Move down where there is room, and saves a pin among the pins', async () => {
  const { press, sees, posted, rightClick, frame, until } = await open({
    pins: [
      { kind: 'item', key: 'chat-2' },
      { kind: 'item', key: 'chat-4' },
    ],
    projects: [...PROJECTS, { path: '/work/none', name: 'None' }],
    chats: [...CHATS, other('chat-5', 'Oil the hinge', '/work/blog')],
  });

  await rightClick('Speed it up');
  await sees('Move down');
  expect(await frame()).not.toContain('Move up');
  await press('J');
  expect(await posted('/api/pins/place')).toEqual({
    pin: { kind: 'item', key: 'chat-2' },
    target: { kind: 'item', key: 'chat-4' },
    place: 'after',
  });
  await until((shown) => shown.indexOf('Hang the door') < shown.indexOf('Speed it up'));
});
