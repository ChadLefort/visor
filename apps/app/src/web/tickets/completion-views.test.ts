import { expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import { withCompletionView } from '@visor/shared/home/completion-views';
import { LinkedItemSchema } from '@visor/shared/link/link';
import type { LinkedNow } from '@visor/shared/link/link';
import { priorityItems } from '@visor/shared/needs-you/priority';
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

  const [completed] = linked[0]?.items ?? [];

  expect(linked[0]?.items.every((item) => z.validate(LinkedItemSchema, item))).toBe(true);
  expect(z.validate(LinkedItemSchema, { ...completed, snoozedUntil: 'not a time' })).toBe(false);
  expect(z.validate(LinkedItemSchema, { ...completed, snoozedUntil: '2026-01-01T12:00:00Z' })).toBe(
    true,
  );
  expect(
    priorityItems({ tickets: linked[0]?.items ?? [] }).waiting.map((item) => item.key),
  ).toEqual(['approval', 'PROJ-1']);
  expect(z.validate(LinkedItemSchema, { ...completed, unseenCompletion: 'yes' })).toBe(false);
});
