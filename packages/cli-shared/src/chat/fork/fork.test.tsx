import { afterEach, expect, test } from 'bun:test';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const ROUTE = '/api/tickets/chat-1/pi-fork';
const COMMAND = "cd '/forks/one' && pi --session '/forks/one/resume.jsonl'";

const MADE = {
  id: 'one',
  ticketKey: 'PROJ-1',
  checkpointId: 'latest',
  createdAt: '2026-12-20T10:00:00.000Z',
  contextScope: 'main-current-context',
  messageCount: 12,
  sha256: 'a'.repeat(64),
  bytes: 1024,
};

const answers = {
  [`GET ${ROUTE}`]: { checkpointId: 'latest' },
  [`POST ${ROUTE}`]: MADE,
  [`${ROUTE}/one/command`]: {
    forkId: 'one',
    cwd: '/forks/one',
    command: COMMAND,
    contextOnly: true,
  },
};

const openFork = async (given: Record<string, unknown>) => {
  const ticket: ConversationSnapshot['ticket'] = {
    ...chatTicket,
    repository: '/work/test-chambers',
  };

  chat = await openChat(conversationFixture({ ticket }), given);
  await chat.sees('Fix the login redirect');
  await chat.type('/fork');
  await chat.sees('Fork this conversation to Pi');
  await chat.enter();
  await chat.sees('Create Pi session');

  return chat;
};

test('makes a Pi session and shows the command that opens it', async () => {
  const { enter, gone, posted, press, sees } = await openFork(answers);

  await enter();
  expect(await posted(ROUTE)).toMatchObject({ checkpointId: 'latest' });
  await sees('Session ready · 12 messages.');
  await sees(COMMAND);
  await sees('Copy command');
  await press('q');
  await gone('Session ready');
});

test('a chat in a VM offers no fork', async () => {
  const ticket: ConversationSnapshot['ticket'] = {
    ...chatTicket,
    repository: '/work/test-chambers',
    workspace: '/in-vm/work/test-chambers',
    vm: '/work/test-chambers',
  };

  chat = await openChat(conversationFixture({ ticket }), {});
  await chat.sees('Fix the login redirect');
  await chat.type('/');
  await chat.sees('Show the diff');
  await chat.type('fork');
  await chat.gone('Show the diff');
  await chat.gone('Fork this conversation to Pi');
});

test('asks for the same session again after a failure', async () => {
  const { allow, click, enter, refuse, sees, sentAll } = await openFork(answers);

  refuse('pi-fork/one/command', 'The disk is full.');
  await enter();
  await sees('The disk is full.');
  allow('pi-fork/one/command');
  await click('Try again');
  await sees('Copy command');

  const [first, second] = await sentAll('pi-fork', 2);

  expect(second).toEqual(first);
});

test('says when the conversation moved on, and starts over', async () => {
  const { enter, sees, sentAll } = await openFork({
    ...answers,
    [`POST ${ROUTE}`]: {
      kind: 'rejected',
      code: 'STALE_CHECKPOINT',
      requestId: 'one',
      checkpointId: 'latest',
    },
  });

  await enter();
  await sees('The conversation changed. Refresh to copy its latest state.');
  await enter();

  const [first, second] = await sentAll('pi-fork', 2);

  expect(second).not.toEqual(first);
});
