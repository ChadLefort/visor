import { afterEach, expect, test } from 'bun:test';

import { pickMessage } from '@visor/shared/browser/browser-pick';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture } from '../backend/conversation.fixture';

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
const LINT = { id: '3', text: 'Fix the lint', images: 0, mode: 'followUp' } as const;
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

test('a waiting message with a picked element shows no markup', async () => {
  const pick = pickMessage({
    kind: 'view',
    url: 'http://localhost:3000/chambers',
    title: 'Chambers',
    image: 'iVBORw0KGgo=',
    size: { width: 1, height: 1 },
  });

  const { sees } = await open(waiting({ ...TESTS, text: `Full width.\n\n${pick}` }));

  await sees('Full width. From the browser:');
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

test('enter on a waiting message that just left does not send the next one', async () => {
  const driver = await open(waiting(TESTS, DOCS, LINT));
  const { enter, gone, press, sees, sent, show, wasSent } = driver;

  await sees('Fix the lint');
  await toQueue(driver);
  await sees('enter Send now');
  show(conversationFixture(waiting(DOCS, LINT)));
  await gone('Run the tests');
  await enter();
  await sees('enter Send now');
  await press('a');
  expect(await sent('send-all-now')).toEqual({ ids: ['2', '3'] });
  expect(wasSent('send-now')).toBe(false);
});

test('enter sends one waiting message after the other', async () => {
  const driver = await open(waiting(TESTS, DOCS, LINT));
  const { enter, gone, press, sees, sentAll, show } = driver;

  await sees('Fix the lint');
  await toQueue(driver);
  await sees('enter Send now');
  await enter();
  await sentAll('send-now', 1);
  show(conversationFixture(waiting(DOCS, LINT)));
  await gone('Run the tests');
  await sees('enter Send now');
  await enter();
  expect(await sentAll('send-now', 2)).toEqual([{ id: '1' }, { id: '2' }]);

  show(conversationFixture(waiting(LINT)));
  await gone('Update the docs');
  await sees('enter Send now');
  await press('i');
  await sees('enter Send');
});

test('a waiting message you took back leaves the cursor on the one beside it', async () => {
  const driver = await open(waiting(TESTS, DOCS), {
    '/api/tickets/chat-1/withdraw': { content: 'Run the tests', images: [] },
  });

  const { gone, press, sees, sent, show } = driver;

  await sees('Update the docs');
  await toQueue(driver);
  await press('x');
  await sent('withdraw');
  await sees('INSERT');
  show(conversationFixture(waiting(DOCS)));
  await gone('After the current step');
  await toQueue(driver);
  await sees('enter Send now');
});

test('x on a waiting message that just left takes no other one back', async () => {
  const driver = await open(waiting(TESTS, DOCS, LINT));
  const { click, enter, gone, press, sees, sentAll, show, wasSent } = driver;

  await click('Update the docs');
  await sees('enter Send now');
  show(conversationFixture(waiting(TESTS, LINT)));
  await gone('Update the docs');
  await press('x');
  await sees('enter Send now');
  await enter();
  expect(await sentAll('send-now', 1)).toEqual([{ id: '1' }]);
  expect(wasSent('withdraw')).toBe(false);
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
