import { afterEach, expect, mock, test } from 'bun:test';

import { conversationFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

void mock.module('@visor/cli-shared/hooks/useSelectionClipboard', () => ({
  copyText: () => {},
  useSelectionClipboard: () => {},
}));

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const REPLY = 'The redirect drops the path. I can fix it.';

const open = async () => {
  chat = await openChat(conversationFixture());
  await chat.sees(REPLY);

  return chat;
};

test('r quotes the picked message, and the quote goes above what you write', async () => {
  const { enter, gone, press, sees, sent, type } = await open();

  await press('k', { ctrl: true });
  await sees('r Quote');
  await press('r');
  await sees('Goes with your next message');
  await sees('INSERT');
  await type('Do it');
  await sees('Do it');
  await enter();

  expect(await sent('messages')).toMatchObject({ content: `> ${REPLY}\n\nDo it` });
  await gone('Goes with your next message');
});

test('moves to a message you wrote, and removes the quote by its button', async () => {
  const { click, gone, press, sees } = await open();

  await press('k', { ctrl: true });
  await sees('r Quote');
  await press('k');
  await press('r');
  await sees('❝  Why does login send me to a blank page?');
  await click('Remove');
  await gone('Goes with your next message');
});

test('quotes only what is selected', async () => {
  const { drag, gone, press, sees } = await open();

  await drag('drops the path');
  await press('k', { ctrl: true });
  await sees('r Quote');
  await press('r');
  await sees('❝  drops the path');
  await gone('❝  The redirect');
});
