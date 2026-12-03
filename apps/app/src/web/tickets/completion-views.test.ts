import { expect, test } from 'bun:test';

import { applyCompletionView, withCompletionView } from '@visor/shared/home/completion-views';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { LinkedNowSchema } from '@visor/shared/link/link';
import type { LinkedNow } from '@visor/shared/link/link';
import { priorityItems } from '@visor/shared/needs-you/priority';
import type { Ticket } from '@visor/shared/types';
import * as z from 'zod/mini';

const ticket: Ticket = {
  key: 'PROJ-1',
  source: 'jira',
  kind: 'coding',
  summary: 'Finished work',
  description: '',
  conversationId: 'owner-conversation',
  mode: 'manual',
  status: 'completed',
  stage: 'babysit',
  stages: [],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-03T00:00:00Z',
  results: [],
  completion: { id: 'answer-2', at: '2026-01-03T00:00:00Z' },
};

test('historical finished work does not flood Needs you, but later completion does', () => {
  expect(withCompletionView(ticket, { viewed: {} }).unseenCompletion).toBeUndefined();
  expect(
    withCompletionView(ticket, { trackingSince: '2026-01-04T00:00:00Z', viewed: {} })
      .unseenCompletion,
  ).toBeUndefined();

  const unseen = withCompletionView(ticket, {
    trackingSince: '2026-01-02T00:00:00Z',
    viewed: { 'owner-conversation': 'answer-1' },
  });

  expect(priorityItems({ tickets: [unseen] }).waiting).toEqual([unseen]);
  expect(
    withCompletionView(ticket, {
      trackingSince: '2026-01-02T00:00:00Z',
      viewed: { 'owner-conversation': 'answer-2' },
    }).unseenCompletion,
  ).toBeUndefined();
});

test('a chat another instance asked for is never unread here, so it stays out of Needs you', () => {
  const chat: Ticket = {
    ...ticket,
    kind: 'chat',
    status: 'waiting',
    linkedFrom: {
      instance: { url: 'https://mac.example.test', name: 'MacBook' },
      chat: { key: 'chat-origin', summary: 'Fix the login bug', path: '/chat/chat-origin' },
    },
  };

  const seen = withCompletionView(chat, { trackingSince: '2026-01-02T00:00:00Z', viewed: {} });

  expect(seen.unseenCompletion).toBeUndefined();
  expect(priorityItems({ tickets: [], chats: [{ ...seen, question: 'Now?' }] })).toMatchObject({
    waiting: [],
    working: [],
  });
});

test('an old acknowledgment cannot clear a newer cached answer or another conversation', () => {
  const unseen = { ...ticket, unseenCompletion: true as const };

  const dashboard: Dashboard = {
    tickets: [unseen],
    chats: [{ ...unseen, key: 'chat-2', conversationId: 'different-owner' }],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  };

  expect(
    applyCompletionView(dashboard, { key: ticket.key, completion: 'answer-1', viewed: true })
      .tickets[0]?.unseenCompletion,
  ).toBe(true);
  expect(
    applyCompletionView(dashboard, { key: ticket.key, completion: 'answer-2', viewed: false })
      .tickets[0]?.unseenCompletion,
  ).toBe(true);

  const viewed = applyCompletionView(dashboard, {
    key: ticket.key,
    completion: 'answer-2',
    viewed: true,
  });

  expect(viewed.tickets[0]?.unseenCompletion).toBeUndefined();
  expect(viewed.chats?.[0]?.unseenCompletion).toBe(true);
  expect(viewed.tickets[0]?.status).toBe('completed');
});

test('linked summaries carry only owner-scoped presentation and keep approvals in Needs you', () => {
  const linked: LinkedNow = [
    {
      instance: { url: 'https://owner.example', name: 'Owner' },
      items: [
        {
          key: ticket.key,
          summary: ticket.summary,
          status: 'completed',
          updatedAt: ticket.updatedAt,
          unseenCompletion: true,
        },
        { key: 'approval', summary: 'Approve', status: 'approval', updatedAt: ticket.updatedAt },
        {
          key: 'chat',
          kind: 'chat',
          summary: 'Answered',
          status: 'waiting',
          updatedAt: ticket.updatedAt,
        },
      ],
    },
  ];

  expect(z.validate(LinkedNowSchema, linked)).toBe(true);
  expect(
    z.validate(LinkedNowSchema, [
      { ...linked[0], items: [{ ...linked[0]?.items[0], snoozedUntil: 'not a time' }] },
    ]),
  ).toBe(false);
  expect(
    z.validate(LinkedNowSchema, [
      { ...linked[0], items: [{ ...linked[0]?.items[0], snoozedUntil: '2026-01-01T12:00:00Z' }] },
    ]),
  ).toBe(true);
  expect(
    priorityItems({ tickets: linked[0]?.items ?? [] }).waiting.map((item) => item.key),
  ).toEqual(['approval', 'PROJ-1']);
  expect(
    z.validate(LinkedNowSchema, [
      { ...linked[0], items: [{ ...linked[0]?.items[0], unseenCompletion: 'yes' }] },
    ]),
  ).toBe(false);
});
