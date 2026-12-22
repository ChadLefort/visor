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

const waiting = (...pending: ConversationSnapshot['pending']): Partial<ConversationSnapshot> => ({
  ticket: { ...chatTicket, status: 'running' },
  pending,
});

const TESTS = { id: '1', text: 'Run the tests', images: 0, mode: 'steer' } as const;
const DOCS = { id: '2', text: 'Update the docs', images: 0, mode: 'followUp' } as const;

const toQueue = async ({ press }: Awaited<ReturnType<typeof open>>) => {
  await press('k', { ctrl: true });
  await press('j');
};

test('takes a waiting message back into the message box, or sends them all, by key', async () => {
  const driver = await open(waiting(TESTS, DOCS), {
    '/api/tickets/chat-1/withdraw': { content: 'Update the docs', images: [] },
  });

  const { press, sees, sent } = driver;

  await sees('Update the docs');
  await toQueue(driver);
  await press('a');
  expect(await sent('send-all-now')).toEqual({ ids: ['1', '2'] });

  await press('j');
  await press('x');
  expect(await sent('withdraw')).toEqual({ id: '2' });
  await sees('INSERT');
});

test('sends one by its button, and a click on its text only selects it', async () => {
  const { click, sees, sentAll } = await open(waiting(TESTS));

  await click('Run the tests');
  await sees('enter Send now');
  await click('Send now  Take back');

  expect(await sentAll('send-now', 1)).toEqual([{ id: '1' }]);
});

test('goes back to the message box once the last one is sent', async () => {
  const driver = await open(waiting(TESTS));
  const { enter, gone, sees, sent, show, type } = driver;

  await sees('Run the tests');
  await toQueue(driver);
  await enter();
  await sent('send-now');
  show(conversationFixture());
  await gone('Run the tests');
  await type('Thanks');
  await sees('Thanks');
});

test('takes a waiting message back with its images', async () => {
  const image = { mimeType: 'image/png', data: 'iVBORw0KGgo=' } as const;

  const { click, enter, sees, sent } = await open(waiting({ ...TESTS, images: 1 }), {
    '/api/tickets/chat-1/withdraw': { content: 'Run the tests', images: [image] },
  });

  await sees('Run the tests · 1 image');
  await click('Take back');
  await sees('Image #1');
  await enter();
  expect(await sent('messages')).toMatchObject({ content: 'Run the tests', images: [image] });
});

test('space s goes to the lists when only messages wait', async () => {
  const { press, sees } = await open(waiting(TESTS));

  await sees('Run the tests');
  await press('k', { ctrl: true });
  await press(' ');
  await sees('Subagents and runs');
  await press('s');
  await sees('enter Send now');
});
