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

const SHELL = {
  command: 'bun run dev',
  shared: true,
  requestId: '0f0e0d0c-0b0a-4908-8706-050403020100',
  output: '',
  truncated: false,
  status: 'running',
  exitCode: null,
  startedAt: 0,
  durationMs: 0,
} as const;

test('ctrl+c stops the reply, then a running command, and only then clears the draft', async () => {
  const { press, type, sees, gone, sent, show, wasSent } = await open({
    ticket: { ...chatTicket, status: 'running' },
    shells: { one: SHELL },
  });

  await sees('Stop');
  await type('Wait');
  await press('c', { ctrl: true });
  expect(await sent('stop')).toEqual({});
  expect(wasSent('shell/stop')).toBe(false);

  show(
    conversationFixture({
      messages: [{ id: 'stopped', role: 'assistant', text: 'I stopped there.' }],
      shells: { one: SHELL },
    }),
  );
  await sees('I stopped there.');
  await press('c', { ctrl: true });
  expect(await sent('shell/stop')).toEqual({ requestId: SHELL.requestId });

  show(conversationFixture());
  await gone('ctrl+c Stop');
  await sees('Wait');
  await press('c', { ctrl: true });
  await sees('Reply to Visor...');
});

test('ctrl+y approves nothing while a subagent is open', async () => {
  const { press, sees, click, enter, sent, wasSent } = await open({
    ticket: {
      ...chatTicket,
      kind: 'coding',
      status: 'approval',
      stage: 'implement',
      stages: [{ id: 'implement', name: 'Implement' }],
    },
    agents: [
      {
        id: 'a1',
        role: 'reviewer',
        assignment: 'Check the fix',
        agentName: 'tester',
        status: 'running',
        statusLabel: 'Working',
      },
    ],
  });

  await click('Check the fix');
  await sees('Other subagents');
  await press('y', { ctrl: true });
  await press('q');
  await sees('Implement is ready to start');
  expect(wasSent('approve')).toBe(false);

  await press('i');
  await enter();
  await press('y', { ctrl: true });
  expect(await sent('approve')).toEqual({ stage: 'implement' });
});

test('puts back a message that did not go, in front of what was typed since', async () => {
  const { type, enter, sees, refuse } = await open();

  refuse('messages', 'Visor is shutting down.');
  await type('First');
  await enter();
  await type('second');
  await sees('Visor is shutting down.');
  await sees('First');
  await sees('second');
});
