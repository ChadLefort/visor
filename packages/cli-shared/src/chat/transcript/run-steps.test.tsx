import { afterEach, expect, test } from 'bun:test';

import type { Message } from '@visor/shared/chats/transcript';

import { openChat } from '../app/chat-driver.fixture';
import { conversationFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

test("a run shows its report, and its prompt once it's opened", async () => {
  chat = await openChat(
    conversationFixture({
      messages: [
        { id: 'asked', role: 'user', text: 'Write the briefing.', reportOnly: true },
        { id: 'report', role: 'assistant', text: 'Dry and sunny.' },
      ],
    }),
  );
  await chat.sees('Dry and sunny.');
  await chat.sees('Prompt and steps');
  expect(await chat.frame()).not.toContain('Write the briefing.');

  await chat.press('k', { ctrl: true });
  await chat.sees('i Write');
  await chat.press('k');
  await chat.enter();
  await chat.sees('Write the briefing.');
  await chat.enter();
  await chat.gone('Write the briefing.');
  await chat.press('O');
  await chat.sees('Write the briefing.');
});

test('Open all opens a run with its tool calls, and closes them again', async () => {
  const call = (id: string): Message => ({
    id,
    role: 'tool',
    text: `Output of ${id}`,
    toolName: 'bash',
    toolCallId: id,
    toolPhase: 'result',
    toolArguments: JSON.stringify({ command: `echo ${id}` }),
  });

  chat = await openChat(
    conversationFixture({
      messages: [
        { id: 'asked', role: 'user', text: 'Write the briefing.', reportOnly: true },
        call('lamp'),
        call('door'),
        { id: 'report', role: 'assistant', text: 'Dry and sunny.' },
      ],
    }),
  );
  await chat.sees('Prompt and steps');
  await chat.press('k', { ctrl: true });
  await chat.sees('i Write');
  await chat.press('k');
  await chat.press('O');
  await chat.sees('Output of lamp');
  await chat.sees('Output of door');
  await chat.press('O');
  await chat.gone('Write the briefing.');
});
