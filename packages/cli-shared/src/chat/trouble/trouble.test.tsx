import { afterEach, test } from 'bun:test';

import { API_PATHS } from '@visor/shared/api/api-paths';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture } from '../backend/conversation.fixture';

const COPILOT = {
  id: 'github-copilot',
  name: 'GitHub Copilot',
  signIn: 'GitHub Copilot',
  apiKey: false,
  configured: false,
};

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

test('a chat whose sign-in was turned down says how to sign in again', async () => {
  chat = await openChat(
    conversationFixture({
      ticket: {
        ...chatTicket,
        failure: { message: '401: Invalid token', at: '2026-12-20T10:00:00.000Z', signIn: true },
      },
    }),
    { [API_PATHS.setupModels]: { providers: [COPILOT], models: [] } },
  );

  await chat.sees('Type /login to sign in again, then send a message.');
  await chat.type('/login');
  await chat.enter();
  await chat.sees('Sign in to a model');
  await chat.sees('GitHub Copilot');
});
