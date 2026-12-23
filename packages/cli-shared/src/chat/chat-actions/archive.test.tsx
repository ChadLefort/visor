import { afterEach, expect, test } from 'bun:test';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

test('archives a chat, and brings it back from the archived ones', async () => {
  chat = await openChat(conversationFixture(), {
    '/api/conversations/archived': { items: [chatTicket], total: 1 },
  });

  const { press, searchFor, enter, sees, posted, show, lastPosted } = chat;

  await sees('Reply to Visor...');
  await press('k', { ctrl: true });
  await press(' ');
  await press('a');
  expect(await posted('/api/conversations/archive')).toEqual({ key: 'chat-1', archived: true });
  await sees('lists your archived chats');

  show(conversationFixture({ ticket: { ...chatTicket, archivedAt: '2026-12-01T00:00:00Z' } }));
  await press('p', { ctrl: true });
  await searchFor('archived');
  await sees('space A');
  await enter();
  await sees('Open one to read it');
  await sees('Fix the login redirect');
  await enter();
  await sees('Reply to Visor...');
  await press('k', { ctrl: true });
  await press(' ');
  await sees('Unarchive');
  await press('a');
  await sees('Back with your other chats.');
  expect(lastPosted('/api/conversations/archive')).toEqual({ key: 'chat-1', archived: false });
});
