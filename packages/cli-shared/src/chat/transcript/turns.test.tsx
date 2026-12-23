import { afterEach, expect, test } from 'bun:test';

import type { Message } from '@visor/shared/chats/transcript';

import { openChat } from '../app/chat-driver.fixture';
import { conversationFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const LONG = Array.from({ length: 40 }, (_, line) => `Step ${line}`).join('\n\n');

const messages: Message[] = ['First', 'Second', 'Third'].flatMap((name): Message[] => [
  { id: `${name}-asked`, role: 'user', text: `${name} question` },
  { id: `${name}-answered`, role: 'assistant', text: LONG },
]);

const openTranscript = async () => {
  chat = await openChat(conversationFixture({ messages }));
  await chat.sees('Step 39');
  await chat.press('k', { ctrl: true });
  await chat.sees('i Write');

  return chat;
};

test('[[ and ]] go from turn to turn, and one bracket alone does nothing', async () => {
  const { press, sees, frame, gone } = await openTranscript();

  await press('[');
  await press('[');
  await sees('Third question');
  await press('[');
  await press('j');
  await press('[');
  expect(await frame()).not.toContain('Second question');
  await press('[');
  await sees('Third question');
  await press('[');
  await press('[');
  await sees('Second question');
  await press(']');
  await press(']');
  await gone('Second question');
  await sees('Third question');
});

test('the list of turns finds one by its words and goes there', async () => {
  const { press, sees, searchFor, enter, gone } = await openTranscript();

  await press('t');
  await sees('Enter goes to one');
  await searchFor('first');
  await gone('Third question');
  await enter();
  await gone('Enter goes to one');
  await sees('First question');
});
