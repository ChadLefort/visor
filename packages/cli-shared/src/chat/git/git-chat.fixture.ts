import type { Ticket } from '@visor/shared/chats/ticket';
import { GIT_ROUTES } from '@visor/shared/git/git';
import type { GitStatus } from '@visor/shared/git/git';
import fixtures from '@visor/shared/git/git.fixtures.json';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture } from '../backend/conversation.fixture';

export const gitChat = () => {
  let chat: Awaited<ReturnType<typeof openChat>> | undefined;

  return {
    open: async (
      answers: Record<string, unknown> = {},
      status: Partial<GitStatus> = {},
      ticket: Partial<Ticket> = {},
    ) => {
      chat = await openChat(
        conversationFixture({ ticket: { ...chatTicket, repository: '/work/app', ...ticket } }),
        {
          [GIT_ROUTES.status.path]: { ...fixtures.status, ...status },
          [GIT_ROUTES.graph.path]: fixtures.graph,
          [GIT_ROUTES.ask.path]: fixtures.ask,
          [GIT_ROUTES.action.path]: { outcome: 'done', message: 'All done.' },
          ...answers,
        },
      );

      await chat.sees('Reply to Visor...');
      await chat.press('g', { ctrl: true });
      await chat.sees('m More');

      return chat;
    },
    close: async () => {
      await chat?.close();
      chat = undefined;
    },
  };
};
