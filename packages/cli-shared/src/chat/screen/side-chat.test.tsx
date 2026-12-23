import { afterEach, expect, test } from 'bun:test';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const ASIDE = conversationFixture({
  ticket: { ...chatTicket, key: 'chat-2', summary: 'What is a redirect?' },
  messages: [{ id: 'aside', role: 'user', text: 'What is a redirect?' }],
});

const openAside = async () => {
  chat = await openChat(conversationFixture(), { '/api/chats': { key: 'chat-2' } });

  chat.show(ASIDE);
  await chat.sees('The redirect drops the path.');
  await chat.type('/btw What is a redirect?');
  await chat.sees('/btw What is a redirect?');
  await chat.enter();
  await chat.sees('Side chat of Fix the login redirect');

  return chat;
};

test('a side chat names the chat it came from, and ctrl+b goes back', async () => {
  const { gone, lastPosted, press, sees } = await openAside();

  expect(lastPosted('/api/chats')).toMatchObject({
    content: 'What is a redirect?',
    sideOf: 'chat-1',
  });
  await sees('ctrl+b Back');
  await press('b', { ctrl: true });
  await sees('The redirect drops the path.');
  await gone('Side chat of');
});

test('a click on the name goes back too', async () => {
  const { click, sees } = await openAside();

  await click('Side chat of Fix the login redirect');
  await sees('The redirect drops the path.');
});
test('a side chat still knows where it came from when you come back to the terminal', async () => {
  const { leave } = await openAside();

  await leave();
  chat = await openChat(
    conversationFixture(),
    {},
    dashboardFixture({ chats: [chatTicket, ASIDE.ticket] }),
  );
  chat.show(ASIDE);

  const { enter, gone, press, sees, searchFor } = chat;

  await sees('The redirect drops the path.');
  await press('p', { ctrl: true });
  await sees('Switch chats');
  await searchFor('What is');
  await gone('Archived chats');
  await enter();
  await sees('Side chat of Fix the login redirect');
});
test('a side chat that starts while you type leaves you where you are', async () => {
  const { promise, resolve } = Promise.withResolvers<{ key: string }>();

  chat = await openChat(conversationFixture(), {
    '/api/chats': () => promise,
  });
  chat.show(ASIDE);

  const { enter, posted, press, sees, sent, type } = chat;

  await sees('The redirect drops the path.');
  await type('/btw What is a redirect?');
  await enter();
  await posted('/api/chats');
  await type('Now fix');
  await sees('Now fix');
  resolve({ key: 'chat-2' });
  await sees('Your side chat started. Press Ctrl-P');
  await type(' the login');
  await sees('Now fix the login');
  await enter();
  expect(await sent('messages')).toMatchObject({ content: 'Now fix the login' });
  await press('k', { ctrl: true });
  await sees('The redirect drops the path.');
});
