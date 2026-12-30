import { test } from 'bun:test';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture } from '../backend/conversation.fixture';

const ROUTE = '/api/tickets/chat-1/pi-fork';
const COMMAND = "cd '/forks/one' && pi --session '/forks/one/resume.jsonl'";

const answers = {
  [`POST ${ROUTE}`]: { id: 'a'.repeat(64), messageCount: 12, command: COMMAND },
};

const openFork = async (given: Record<string, unknown>) => {
  const ticket: ConversationSnapshot['ticket'] = {
    ...chatTicket,
    repository: '/work/test-chambers',
  };

  const chat = await openChat(conversationFixture({ ticket }), given);

  await chat.sees('Fix the login redirect');
  await chat.type('/fork');
  await chat.sees('Fork this conversation to Pi');
  await chat.enter();
  await chat.sees('Create Pi session');

  return chat;
};

test('makes a Pi session and shows the command that opens it', async () => {
  const { enter, gone, press, sees } = await openFork(answers);

  await enter();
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

  const chat = await openChat(conversationFixture({ ticket }), {});

  await chat.sees('Fix the login redirect');
  await chat.type('/');
  await chat.sees('Show the diff');
  await chat.type('fork');
  await chat.gone('Show the diff');
  await chat.gone('Fork this conversation to Pi');
});

test('tries again after a failure', async () => {
  const { allow, click, enter, refuse, sees } = await openFork(answers);

  refuse('pi-fork', 'The disk is full.');
  await enter();
  await sees('The disk is full.');
  allow('pi-fork');
  await click('Try again');
  await sees('Copy command');
});
