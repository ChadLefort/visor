import { afterEach, test } from 'bun:test';

import { chatTicket, conversationFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

test('a failed chat says that a message tries again', async () => {
  chat = await openChat(
    conversationFixture({
      ticket: {
        ...chatTicket,
        failure: { message: 'The provider is overloaded.', at: '2026-12-20T10:00:00.000Z' },
      },
    }),
  );

  await chat.sees("Visor's last response failed: The provider is overloaded.");
  await chat.sees('Send a message to try again.');
});
