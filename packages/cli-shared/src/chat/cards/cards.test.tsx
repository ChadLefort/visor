import { afterEach, expect, test } from 'bun:test';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const open = async (changes: Partial<ConversationSnapshot>, answers?: Record<string, unknown>) => {
  chat = await openChat(conversationFixture(changes), answers);
  await chat.sees('Fix the login redirect');

  return chat;
};

const CAKE = { url: 'http://cake.test', name: 'cake' };
const MODEL = { provider: 'anthropic', modelId: 'claude-opus-5-6' };

const FAILED = {
  id: 'one',
  instance: CAKE,
  status: 'failed',
  error: 'Claude Opus 5.6 is not signed in there.',
  model: MODEL,
} as const;

const asked = (
  sendOutcome: ConversationSnapshot['messages'][number]['sendOutcome'],
): ConversationSnapshot['messages'] => [
  { id: 'asked', role: 'user', text: '@cake check the redirect', sendOutcome },
];

const HANDED = { messages: asked({ ids: ['one'] }), handOffs: [FAILED] };

test('a hand-off that failed is tried again by enter', async () => {
  const { enter, press, sees, sentAll } = await open(HANDED);

  await sees("Couldn't start on cake: Claude Opus 5.6 is not signed in there.");
  await press('k', { ctrl: true });
  await sees('enter Try again');
  await enter();
  expect(await sentAll('hand-offs/retry', 1)).toEqual([{ id: 'one' }]);
});

test('m starts a hand-off that failed on the default model there', async () => {
  const { press, sees, sentAll } = await open(HANDED);

  await press('k', { ctrl: true });
  await sees('m Use its default model');
  await press('m');
  expect(await sentAll('hand-offs/retry', 1)).toEqual([{ id: 'one', withoutModel: true }]);
});

test('a hand-off that failed is tried again by its buttons', async () => {
  const { click, sentAll } = await open(HANDED);

  await click("Use cake's default model");
  expect(await sentAll('hand-offs/retry', 1)).toEqual([{ id: 'one', withoutModel: true }]);
});

test('says what a message changed as it was sent', async () => {
  const { sees } = await open({
    messages: asked({
      ids: [],
      switched: { ...MODEL, thinkingLevel: 'high' },
      workflow: { id: 'feature', name: 'Feature', outcome: 'needs-project' },
    }),
  });

  await sees('Switched to');
  await sees('Feature needs a project here');
});

const answered = (
  toolName: string,
  text: string,
  toolArguments = '{}',
): ConversationSnapshot['messages'][number] => ({
  id: toolName,
  role: 'tool',
  text,
  toolName,
  toolCallId: toolName,
  toolPhase: 'result',
  toolArguments,
});

test('opens a chat Visor started here, and what it saved in the browser', async () => {
  const { click, enter, opened, press, sees, show } = await open({
    artifacts: [
      {
        id: 'plan',
        title: 'Login plan',
        kind: 'markdown',
        versions: [2, 1],
        updatedAt: '2026-12-20T10:00:00.000Z',
        bytes: 10,
      },
    ],
    messages: [
      answered(TOOL_NAMES.create_artifact, 'Saved artifact "Login plan" (id plan, version 2).'),
      answered(
        TOOL_NAMES.hand_off,
        'Started the chat "Write the docs" (chat-2). It works on its own; the owner sees it under Chats.',
        JSON.stringify({ action: 'chat' }),
      ),
    ],
  });

  show(
    conversationFixture({
      ticket: { ...chatTicket, key: 'chat-2', summary: 'Write the docs' },
      messages: [{ id: 'docs', role: 'user', text: 'Cover the login page' }],
    }),
  );
  await sees('Login plan  Document · version 2');
  await sees('Write the docs  Started a chat');
  await click('Login plan');
  await opened('/api/tickets/chat-1/artifacts/plan');
  await press('j');
  await enter();
  await sees('Cover the login page');
});
test('opens a Claude artifact and a chat on another instance in the browser, and a deleted one not', async () => {
  const link = Promise.withResolvers<unknown>();
  const url = 'https://claude.ai/artifact/abc123';

  const { enter, frame, opened, press, sees } = await open(
    {
      messages: [
        answered(TOOL_NAMES.create_artifact, 'Saved artifact "Old plan" (id old, version 1).'),
        {
          ...answered('Artifact', 'Published'),
          artifacts: [{ id: 'abc123', title: 'Login flow', url }],
        },
        ...asked({ ids: ['one'] }),
      ],
      handOffs: [
        {
          id: 'one',
          instance: CAKE,
          status: 'started',
          chat: { key: 'chat-9', summary: 'Check it' },
        },
      ],
    },
    {
      '/api/instances/status': { online: true },
      '/api/link': () => link.promise,
    },
  );

  await sees('Old plan  Deleted');
  await sees('Login flow  claude.ai');
  await sees('Check it  Started on cake');
  await press('k', { ctrl: true });
  await sees('enter Open');
  await enter();
  link.resolve({
    linked: true,
    self: 'http://here.test',
    master: 'http://here.test',
    members: [{ url: 'http://here.test', name: 'here' }, CAKE],
    sync: { todos: false, calendar: false },
  });
  await opened('http://cake.test/chat/chat-9');
  await press('k');
  await press('k');
  await sees('enter Open');
  await enter();
  await opened(url);
  expect((await frame()).split('\n').find((line) => line.includes('Old plan'))).not.toContain('→');
});
