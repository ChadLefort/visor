import { expect, test } from 'bun:test';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { openChat } from '../app/chat-driver.fixture';
import { conversationFixture } from '../backend/conversation.fixture';

const OFFER: ConversationSnapshot['messages'][number] = {
  id: 'offer',
  role: 'tool',
  text: '',
  toolName: TOOL_NAMES.ask,
  toolCallId: 'offer',
  toolPhase: 'call',
  toolArguments: JSON.stringify({
    waiting: false,
    question: 'What next?',
    options: [{ label: 'Run the tests' }, { label: 'Open a pull request' }],
  }),
};

const open = async () => {
  const chat = await openChat(conversationFixture({ messages: [OFFER] }));

  await chat.sees('What next?');

  return chat;
};

test('ctrl+x puts suggested replies away', async () => {
  const { gone, press, sent } = await open();

  await press('x', { ctrl: true });
  await gone('What next?');
  expect(await sent('replies/dismiss')).toEqual({ offer: 'offer' });
});

test('brings them back when Visor could not', async () => {
  const { click, refuse, sees } = await open();

  refuse('replies/dismiss', 'Visor is restarting.');
  await click('Dismiss');
  await sees('Visor is restarting.');
  await sees('What next?');
});
