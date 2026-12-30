import { describe, expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { TicketSchema, TicketStatusSchema } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';
import type { Dashboard } from '../home/dashboard';
import { isNoticePath, newNotices, notificationUrl, taskNotices, ticketNoticeId } from './notices';
import cases from './notices.fixtures.json';

const dashboard = (...tickets: Ticket[]): Dashboard => ({
  tickets,
  archivedCount: 0,
  doneTodos: 0,
  jira: { enabled: false, baseline: false },
  capabilities: { chrome: false },
});

const coding: Ticket = {
  key: 'PROJ-1',
  source: 'jira',
  kind: 'coding',
  summary: 'Summarize supplied notes',
  description: 'Notes for review',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  results: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('task notices', () => {
  test('notify again when the same ticket needs the owner at a later stage', () => {
    const seen = new Set<string>();
    const first = taskNotices(dashboard({ ...coding, status: 'approval', stage: 'branch' }));
    const later = taskNotices(dashboard({ ...coding, status: 'approval', stage: 'reproduce' }));

    expect(newNotices(seen, first)).toHaveLength(1);
    expect(newNotices(seen, first)).toHaveLength(0);
    expect(newNotices(seen, later)).toHaveLength(1);
    expect(notificationUrl({ ticket: 'PROJ-1' })).toBe('/work/PROJ-1');
  });

  test('a cleared notice stays hidden until its ticket needs the owner again', () => {
    const ready = { ...coding, status: 'approval' as const, stage: 'branch' as const };
    const [shown] = taskNotices(dashboard(ready));
    const cleared = [shown.id];

    expect(taskNotices({ ...dashboard(ready), clearedNotices: cleared })).toEqual([]);
    expect(
      taskNotices({ ...dashboard({ ...ready, stage: 'reproduce' }), clearedNotices: cleared }),
    ).toHaveLength(1);
  });
});

test('snoozing a ticket keeps its notice id', () => {
  const blocked = { ...coding, status: 'blocked' as const, blocker: 'Which?' };
  const later = new Date(Date.now() + 60_000).toISOString();

  expect(ticketNoticeId({ ...blocked, snoozedUntil: later })).toBe(ticketNoticeId(blocked));
  expect(ticketNoticeId(blocked)).toStartWith('PROJ-1:blocked:');
});

test('a blocked chat leads with its summary and says what blocks it', () => {
  const chat = { ...coding, key: 'chat-1', summary: 'Morning briefing' };

  expect(
    taskNotices(dashboard({ ...chat, status: 'blocked', blocker: 'Which command?' }))[0],
  ).toMatchObject({ title: 'Morning briefing', detail: 'Blocked: Which command?' });
});

describe('split notices', () => {
  const waiting = (since: string): Ticket => ({
    ...coding,
    status: 'running',
    runsWaiting: [{ key: 'task-1', summary: 'API part', kind: 'question', since }],
  });

  test('a conversation whose run waits notifies for it, once for each new wait', () => {
    const [first] = taskNotices(dashboard(waiting('2026-01-01T00:00:00.000Z')));
    const [again] = taskNotices(dashboard(waiting('2026-01-01T00:00:00.000Z')));
    const [next] = taskNotices(dashboard(waiting('2026-01-02T00:00:00.000Z')));

    expect(first).toMatchObject({
      title: 'PROJ-1 · Waiting for you',
      detail: 'API part asks a question',
    });
    expect(again?.id).toBe(first?.id);
    expect(next?.id).not.toBe(first?.id);
  });
});

test('a notice opens only a page of its own Visor, and never a Rex pane', () => {
  for (const path of ['/chat/chat-1', '/work/PROJ-1', '/calendar?date=2026-11-07', '/bot']) {
    expect(isNoticePath(path)).toBe(true);
  }

  for (const path of [
    'https://evil.invalid',
    '//evil.invalid',
    String.raw`/\evil.invalid`,
    'chat',
    '/rex/s/b',
  ]) {
    expect(isNoticePath(path)).toBe(false);
  }
});

test.each(cases)(
  'a task notice: $name',
  ({ dashboard: { tickets, clearedNotices }, now, notices }) => {
    expect(
      taskNotices(
        { tickets: tickets.map((ticket) => z.parse(TicketSchema, ticket)), clearedNotices },
        Date.parse(now),
      ),
    ).toEqual(
      notices.map((notice) => ({ ...notice, status: z.parse(TicketStatusSchema, notice.status) })),
    );
  },
);
