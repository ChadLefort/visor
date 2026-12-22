import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

const PICTURE = new Bun.Image(
  Uint8Array.fromBase64(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
).png();

const HELPER = {
  id: 'a1',
  role: 'reviewer',
  assignment: 'Check the fix',
  agentName: 'tester',
  status: 'running',
  statusLabel: 'Working',
} as const;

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

test('enter allows nothing that comes up while an image waits in the message box', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-asking-'));
  const picture = join(folder, 'picture.png');

  await writeFile(picture, await PICTURE.bytes());

  const { enter, paste, press, sees, sentAll, show } = await open();

  await paste(picture);
  await sees('Image #1');
  show(conversationFixture({ messages: [asked('one', 'Keep the old route?')] }));
  await sees('Your message is kept for after this.');
  await enter();
  show(conversationFixture({ permission: { ...PERMISSION, id: 'second' } }));
  await sees('Run rm -rf dist?');
  await enter();
  await press('ARROW_DOWN');
  await press('ARROW_DOWN');
  await enter();

  expect(await sentAll('permission', 1)).toEqual([{ id: 'second' }]);
  expect(chat?.wasSent('messages')).toBe(false);
});

test('keeps your own answer through a subagent and a restart, until the question is gone', async () => {
  const waiting = { messages: [asked('one', 'Keep the old route?')], agents: [HELPER] };
  const first = await open(waiting);

  await first.sees('Keep the old route?');
  await first.press('3');
  await first.type('Only for a week');
  await first.sees('Only for a week');
  await first.click('Check the fix');
  await first.sees('Other subagents');
  await first.press('q');
  await first.sees('Only for a week');
  await first.leave();

  const second = await open(waiting);

  await second.sees('Only for a week');
  second.show(conversationFixture());
  await second.sees('Reply to Visor...');
  second.show(conversationFixture(waiting));
  await second.sees('Something else...');
});

test('enter allows nothing that comes up while a quote waits to be sent', async () => {
  const { enter, press, sees, sentAll, show, wasSent } = await open();

  await press('k', { ctrl: true });
  await sees('r Quote');
  await press('r');
  await sees('Goes with your next message');
  show(conversationFixture({ permission: PERMISSION }));
  await sees('Run rm -rf dist?');
  await enter();
  expect(wasSent('permission')).toBe(false);
  await press('ARROW_DOWN');
  await enter();
  expect(await sentAll('permission', 1)).toHaveLength(1);
});

test('shows the question before the permission when both wait', async () => {
  const { enter, sees, sent, show } = await open({
    messages: [asked('one', 'Keep the old route?')],
    permission: PERMISSION,
  });

  await sees('Keep the old route?');
  await enter();
  expect(await sent('messages')).toMatchObject({ content: 'Keep it' });
  show(conversationFixture({ permission: PERMISSION }));
  await sees('Run rm -rf dist?');
});
