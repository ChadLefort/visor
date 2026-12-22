import { afterEach, expect, test } from 'bun:test';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { conversationFixture } from '../backend/conversation.fixture';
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

const asked = (id: string, question: string): ConversationSnapshot['messages'][number] => ({
  id,
  role: 'tool',
  text: '',
  toolName: TOOL_NAMES.ask,
  toolCallId: id,
  toolPhase: 'call',
  toolArguments: JSON.stringify({
    question,
    options: [{ label: 'Keep it' }, { label: 'Drop it' }],
  }),
});

const PERMISSION = {
  id: 'rm',
  title: 'Run rm -rf dist?',
  options: [{ id: 'allow', label: 'Allow' }],
} satisfies ConversationSnapshot['permission'];

test('a prompt that comes up mid-sentence takes no key until an arrow picks an answer', async () => {
  const { type, enter, press, sees, show, sent, wasSent } = await open();

  await type('Also ');
  await sees('Also');
  show(conversationFixture({ permission: PERMISSION }));
  await sees('Run rm -rf dist?');
  await type('1 a');
  await enter();
  await press('ARROW_DOWN');
  await press('ARROW_DOWN');
  await enter();

  expect(await sent('permission')).toEqual({ id: 'rm' });
  expect(wasSent('messages')).toBe(false);

  show(conversationFixture());
  await sees('Also');
});

test('sends an answer once, however often enter is pressed', async () => {
  const { enter, show, sees, sentAll, type } = await open({
    messages: [asked('one', 'Keep the old route?')],
  });

  await sees('Keep the old route?');
  await enter();
  await enter();
  await sentAll('messages', 1);
  show(conversationFixture());
  await sees('Reply to Visor...');
  await type('Next');
  await enter();

  expect(await sentAll('messages', 2)).toMatchObject([{ content: 'Keep it' }, { content: 'Next' }]);
});

test('ctrl+c clears an answer being written, not the message waiting behind it', async () => {
  const { type, press, show, sees, gone } = await open();

  await type('For later');
  show(conversationFixture({ messages: [asked('one', 'Keep the old route?')] }));
  await sees('Keep the old route?');
  await press('ARROW_DOWN');
  await press('3');
  await type('Only for a week');
  await sees('Only for a week');
  await press('c', { ctrl: true });
  await gone('Only for a week');
  show(conversationFixture());
  await sees('For later');
});
