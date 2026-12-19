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
  test('notify only when a ticket needs the owner or finishes', () => {
    const titles = taskNotices(
      dashboard(
        { ...coding, key: 'PROJ-1', status: 'approval', stage: 'implement' },
        { ...coding, key: 'PROJ-2', status: 'blocked', blocker: 'Which command?' },
        { ...coding, key: 'PROJ-3', status: 'running' },
        { ...coding, key: 'PROJ-4', status: 'stopped' },
        { ...coding, key: 'PROJ-5', status: 'completed' },
      ),
    ).map((notice) => [notice.title, notice.detail]);

    expect(titles).toEqual([
      ['PROJ-1 · Ready for Implement', coding.summary],
      ['PROJ-2 · Blocked', 'Which command?'],
      ['PROJ-5 · Completed', coding.summary],
    ]);
  });

  test('name the stage a ticket is ready for as its workflow does, never by its id', () => {
    const [ready] = taskNotices(
      dashboard({
        ...coding,
        status: 'approval',
        stage: 'stage-k3x9q2ab',
        stages: [{ id: 'stage-k3x9q2ab', name: 'Accessibility review' }],
      }),
    );

    expect(ready?.title).toBe('PROJ-1 · Ready for Accessibility review');
  });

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

test('a snoozed ticket stays quiet until its snooze ends', () => {
  const blocked = { ...coding, key: 'PROJ-1', status: 'blocked' as const, blocker: 'Which?' };
  const later = new Date(Date.now() + 60_000).toISOString();
  const earlier = new Date(Date.now() - 60_000).toISOString();

  expect(taskNotices(dashboard({ ...blocked, snoozedUntil: later }))).toEqual([]);
  expect(taskNotices(dashboard({ ...blocked, snoozedUntil: earlier }))).toHaveLength(1);
  expect(ticketNoticeId({ ...blocked, snoozedUntil: later })).toBe(ticketNoticeId(blocked));
  expect(ticketNoticeId(blocked)).toStartWith('PROJ-1:blocked:');
});

test('an archived ticket stays quiet', () => {
  const completed = { ...coding, status: 'completed' as const };

  expect(taskNotices(dashboard({ ...completed, archivedAt: coding.createdAt }))).toEqual([]);
  expect(taskNotices(dashboard(completed))).toHaveLength(1);
});

test('a local task or chat is named by its summary, never its generated id', () => {
  const key = 'chat-3f2b1c9e-8a4d-4e6f-9b1a-7c5d2e8f1a3b';
  const chat = { ...coding, key, summary: 'Morning briefing' };

  expect(taskNotices(dashboard({ ...chat, status: 'waiting' }))[0]).toMatchObject({
    title: 'Morning briefing',
    detail: 'Waiting for you',
    target: { ticket: key },
  });
  expect(
    taskNotices(dashboard({ ...chat, status: 'blocked', blocker: 'Which command?' }))[0],
  ).toMatchObject({ title: 'Morning briefing', detail: 'Blocked: Which command?' });
  expect(taskNotices(dashboard({ ...coding, key: 'PROJ-1', status: 'waiting' }))[0]).toMatchObject({
    title: 'PROJ-1 · Waiting for you',
    detail: coding.summary,
  });
  expect(
    taskNotices(dashboard({ ...chat, status: 'waiting', question: 'Which plan?' }))[0],
  ).toMatchObject({ title: 'Morning briefing', detail: 'Waiting for you: Which plan?' });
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

  test('a run notifies nothing itself', () => {
    expect(
      taskNotices(dashboard({ ...coding, runOf: { key: 'PROJ-9', summary: 'Split' } })),
    ).toEqual([]);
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
