import { afterEach, expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';

import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const PULL = 'https://github.com/example/shop/pull/12';

const open = async (ticket: Ticket, answers: Record<string, unknown> = {}) => {
  chat = await openChat(
    conversationFixture({ ticket }),
    {
      '/api/jira/issues/suggestions': [],
      '/api/jira/issues/search': [],
      '/api/github/pulls': { login: 'octo', authored: [], reviewing: [] },
      '/api/github/pulls/search': [],
      '/api/github/tickets/SHOP-7/pulls': [],
      ...answers,
    },
    dashboardFixture({ chats: [ticket] }),
  );

  await chat.sees('Reply to Visor...');
  await chat.press('p', { ctrl: true });
  await chat.type('link a ticket');
  await chat.sees('Link a ticket or pull request');
  await chat.enter();
  await chat.sees('Search tickets and pull requests');

  return chat;
};

test('links a ticket and a pull request pasted whole, and stays open for more', async () => {
  const { press, type, enter, sees, sentAll, showDashboard } = await open(chatTicket);

  await sees('Nothing matches.');
  await type('SHOP-7');
  await sees('Tickets');
  await enter();
  expect(await sentAll('links', 1)).toEqual([{ linkedTickets: [{ key: 'SHOP-7' }] }]);

  showDashboard(dashboardFixture({ chats: [{ ...chatTicket, linkedTicket: { key: 'SHOP-7' } }] }));

  await sees('Linked');
  await press('u', { ctrl: true });
  await type(PULL);
  await sees('shop#12');
  await enter();
  expect((await sentAll('links', 2)).at(-1)).toEqual({ pullRequest: PULL });
});

test('takes a link off, but not one a finished part opened', async () => {
  const pull = { number: 12, url: PULL };

  const { press, enter, sees, sentAll } = await open({
    ...chatTicket,
    linkedTicket: { key: 'SHOP-7', summary: 'Login loops' },
    pullRequests: [pull],
    results: [
      {
        stage: 'review',
        outcome: 'completed',
        summary: 'Done',
        recordedAt: chatTicket.createdAt,
        part: { pullRequest: pull },
      },
    ],
  });

  await sees('Login loops');
  await press('ARROW_DOWN');
  await enter();
  await sees('so it stays linked');
  await press('ARROW_UP');
  await enter();
  expect(await sentAll('links', 1)).toEqual([{ unlinkTicket: 'SHOP-7' }]);
});
