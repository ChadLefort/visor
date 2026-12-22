import { afterEach, expect, test } from 'bun:test';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { chatTicket, conversationFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const open = async (
  changes: Partial<ConversationSnapshot> = {},
  answers?: Record<string, unknown>,
) => {
  chat = await openChat(conversationFixture(changes), answers);
  await chat.sees('Fix the login redirect');

  return chat;
};

const page = (from: string, count = 40): ConversationSnapshot['messages'] =>
  Array.from({ length: count }, (_, at) => ({
    id: `${from}-${at}`,
    role: 'user',
    text: `${from} message ${at}.`,
  }));

const EARLIER = '/api/tickets/chat-1/earlier?pages=';

test('reads older messages on the way up, and keeps the reader where they were', async () => {
  const { press, sees, gone, rowOf } = await open(
    { messages: page('new'), earlier: true },
    { [`${EARLIER}1`]: { messages: page('old') } },
  );

  await sees('new message 39.');
  await press('k', { ctrl: true });
  await press('g');

  const place = await rowOf('new message 0.');

  await gone('Reading earlier messages');
  await gone('↑ Earlier messages');
  expect(await rowOf('new message 0.')).toBe(place);

  await press('u');
  await sees('old message 39.');
  await press('g');
  await sees('old message 0.');
});

test('says what went wrong, and reads them again when asked', async () => {
  const { press, sees, gone, refuse, allow } = await open(
    { messages: page('new'), earlier: true },
    { [`${EARLIER}2`]: { messages: page('old', 2) } },
  );

  refuse('earlier', 'The disk is full.');
  await sees('new message 39.');
  await press('k', { ctrl: true });
  await press('g');
  await sees('The disk is full.');
  allow('earlier');
  await press('g');
  await gone('The disk is full.');
  await gone('Reading earlier messages');
  await press('g');
  await sees('old message 0.');
});

test('fills a chat too short to scroll, and follows the newest message after', async () => {
  const { sees, show } = await open(
    { messages: page('new', 2), earlier: true },
    { [`${EARLIER}1`]: { messages: page('old', 3) } },
  );

  await sees('old message 0.');
  show(conversationFixture({ messages: [...page('new', 2), ...page('then')], earlier: true }));
  await sees('then message 39.');
});

test('leaves a reader be when their last message slides away, and goes to the end when they send', async () => {
  const says = Array.from({ length: 60 }, (_, at) => ({
    id: `said-${at}`,
    role: 'assistant' as const,
    text: `Line ${at}.`,
  }));

  const { press, sees, show, frame, type, enter, sent } = await open({
    messages: [{ id: 'asked', role: 'user', text: 'The question.' }, ...says],
  });

  await sees('Line 59.');
  await press('k', { ctrl: true });
  await press('u');
  await sees('↓ Latest');
  show(conversationFixture({ messages: says, ticket: { ...chatTicket, summary: 'Moved along' } }));
  await sees('Moved along');
  await sees('i Write');
  expect(await frame()).toContain('↓ Latest');

  await press('i');
  await type('Go on');
  await enter();
  await sent('messages');
  await sees('Line 59.');
});
