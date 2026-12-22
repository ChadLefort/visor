import { afterEach, expect, test } from 'bun:test';

import { queryClient } from '@visor/cli-shared/query-client';
import type { Ticket } from '@visor/shared/chats/ticket';

import { chatTicket, conversationFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const MODELS = '/api/tickets/chat-1/models';

const { model } = conversationFixture().agent;

const catalog = (...models: object[]) => ({ models, workspace: { path: null, branch: null } });

const open = async (answers: Record<string, unknown> = {}, ticket: Partial<Ticket> = {}) => {
  chat = await openChat(conversationFixture({ ticket: { ...chatTicket, ...ticket } }), answers);
  await chat.sees('Reply to Visor...');

  return chat;
};

test('offers /model only with another model to switch to, and keeps one typed anyway', async () => {
  const { type, enter, sees, gone, frame, wasSent } = await open({ [MODELS]: catalog(model) });

  await type('/mo');
  await gone('Switch the model');
  await type('del astra');
  await enter();
  await sees('/model astra');
  expect(await frame()).not.toContain('Search');
  expect(wasSent('settings')).toBe(false);
});

test('/model switches to the model it names', async () => {
  const { type, enter, sees, sent, until } = await open({
    [MODELS]: catalog(model, { ...model, id: 'claude-sonnet-5', name: 'Claude Sonnet 5' }),
  });

  await type('/mod');
  await sees('Switch the model (now');
  await until(() => !queryClient.isFetching());
  await type('el sonnet');
  await enter();
  expect(await sent('settings')).toMatchObject({ modelId: 'claude-sonnet-5' });
});

test('offers /diff only in a chat with a repository', async () => {
  const plain = await open();

  await plain.type('/');
  await plain.sees('Summarize the conversation');
  await plain.type('di');
  await plain.gone('/compact');
  expect(await plain.frame()).not.toContain('Show the diff');
  await plain.close();

  const coding = await open({}, { repository: '/work/app' });

  await coding.type('/di');
  await coding.sees('Show the diff');
});
