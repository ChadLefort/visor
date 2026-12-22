import { afterEach, expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import { todo } from '@visor/shared/todos/todo.fixture';

import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { event, eventPath, EVENTS } from '../planning/event.fixture';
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
    dashboardFixture({ chats: [ticket], todos: [todo] }),
  );

  await chat.sees('Reply to Visor...');
  await chat.press('p', { ctrl: true });
  await chat.type('link a todo');
  await chat.sees('Link a todo, event, ticket or pull request');
  await chat.enter();
  await chat.sees(todo.title);

  return chat;
};

test('links a ticket and a pull request pasted whole, and stays open for more', async () => {
  const { press, type, enter, sees, sentAll, showDashboard } = await open(chatTicket);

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

test('links a todo and an event, which keep the link themselves', async () => {
  const { type, press, enter, sees, posted } = await open(chatTicket, {
    ...EVENTS,
    [`/api/todos/${todo.id}/edit`]: { ...todo, conversationKeys: [chatTicket.key] },
  });

  await enter();

  expect(await posted(`/api/todos/${todo.id}/edit`)).toMatchObject({
    title: todo.title,
    conversationKeys: [chatTicket.key],
  });

  await type('cake');
  await sees('2026-01-02');
  await press('ARROW_DOWN');
  await enter();

  expect(await posted(`${eventPath}/edit`)).toMatchObject({
    revision: event.revision,
    links: { conversationKeys: [chatTicket.key] },
  });
});

test('keeps an event that only comes with a linked todo', async () => {
  const { click, sees, wasPosted } = await open(chatTicket, {
    ...EVENTS,
    [`/api/planning/${chatTicket.key}`]: {
      todos: [],
      events: [
        {
          id: event.id,
          title: event.title,
          start: '2026-01-02',
          end: '2026-01-03',
          allDay: true,
          timeZone: 'UTC',
        },
      ],
    },
  });

  await sees('Linked');
  await click(event.title);
  await sees('so it stays linked');
  expect(wasPosted(`${eventPath}/edit`)).toBe(false);
});
