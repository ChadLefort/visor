import { expect, it } from 'bun:test';

import { PlannedItemSchema } from '@visor/shared/calendar/planned';
import type { Cron } from '@visor/shared/crons/crons';
import type { Todo } from '@visor/shared/todos/todo-list';
import type { Ticket } from '@visor/shared/types';
import * as z from 'zod/mini';

import { plannedItems, scheduledRuns } from './planned';
import type { Planning } from './planned';

const NOW = Date.parse('2030-04-14T00:00:00.000Z');

const todo: Todo = {
  id: 'todo-12345678-1234-4234-8234-123456789abc',
  revision: 0,
  title: 'Summarize supplied notes',
  notes: '',
  createdAt: '2030-01-01T00:00:00.000Z',
  updatedAt: '2030-01-01T00:00:00.000Z',
};

const chat: Ticket = {
  key: 'chat-wake',
  source: 'local',
  kind: 'chat',
  summary: 'Wake up conversation',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  results: [],
  createdAt: '2030-01-01T00:00:00.000Z',
  updatedAt: '2030-01-01T00:00:00.000Z',
};

const cron: Cron = {
  id: 'cron-fixture',
  name: 'Morning briefing',
  prompt: 'Summarize the day.',
  timeZone: 'UTC',
  schedule: { kind: 'interval', every: 24, unit: 'hours' },
  summary: 'Every 24 hours',
  enabled: true,
  revision: 0,
  createdAt: '2030-01-01T00:00:00.000Z',
  updatedAt: '2030-01-01T00:00:00.000Z',
  runs: [],
};

const planned = (dashboard: Partial<Planning>, start: string, end: string, timeZone = 'UTC') =>
  z.parse(
    z.array(PlannedItemSchema),
    plannedItems({ tickets: [], ...dashboard }, { start, end, timeZone }, NOW),
  );

it('puts due todos and snoozes on their day where the owner is, and leaves completed todos out', () => {
  const items = planned(
    {
      todos: [
        { ...todo, dueAt: '2030-04-16T01:00:00.000Z' },
        {
          ...todo,
          id: 'todo-12345678-1234-4234-8234-123456789abd',
          dueAt: '2030-04-16T01:00:00.000Z',
          completedAt: '2030-04-14T01:00:00.000Z',
        },
      ],
      tickets: [{ ...chat, snoozedUntil: '2030-04-16T02:00:00.000Z' }],
      chats: [{ ...chat, snoozedUntil: '2030-04-16T02:00:00.000Z' }],
    },
    '2030-04-15',
    '2030-04-17',
    'America/Los_Angeles',
  );

  expect(items).toEqual([
    {
      id: todo.id,
      kind: 'todo',
      title: todo.title,
      day: '2030-04-15',
      at: '2030-04-16T01:00:00.000Z',
      todo: todo.id,
    },
    {
      id: chat.key,
      kind: 'snoozed',
      title: chat.summary,
      day: '2030-04-15',
      at: '2030-04-16T02:00:00.000Z',
      chat: chat.key,
    },
  ]);
});

it('keeps interval runs anchored to the scheduler next run', () => {
  const hourly = {
    ...cron,
    schedule: { kind: 'interval' as const, every: 1, unit: 'hours' as const },
    nextRunAt: '2030-04-15T09:23:00.000Z',
  };

  const runs = (after: string, end: string) =>
    scheduledRuns(hourly, new Date(after), new Date(end)).map((at) => at.toISOString());

  expect(runs('2030-04-15T09:00:00Z', '2030-04-15T11:00:00Z')).toEqual([
    '2030-04-15T09:23:00.000Z',
    '2030-04-15T10:23:00.000Z',
  ]);
  expect(runs('2030-04-15T10:00:00Z', '2030-04-15T11:00:00Z')).toEqual([
    '2030-04-15T10:23:00.000Z',
  ]);
});

it('collapses a day of frequent runs into one row with its times and label, and keeps a few runs as rows', () => {
  const runs = (every: number) =>
    planned(
      {
        crons: [
          {
            ...cron,
            schedule: { kind: 'interval', every, unit: 'hours' },
            nextRunAt: '2030-04-15T00:46:00.000Z',
          },
        ],
      },
      '2030-04-15',
      '2030-04-17',
    ).flatMap((item) => (item.kind === 'run' ? [item] : []));

  const hourly = runs(1);

  expect(
    hourly.map(({ day, at, runs: shared }) => [day, at, shared?.times.length, shared?.label]),
  ).toEqual([
    ['2030-04-15', '2030-04-15T00:46:00.000Z', 24, 'Every hour, 24 runs'],
    ['2030-04-16', '2030-04-16T00:46:00.000Z', 24, 'Every hour, 24 runs'],
  ]);
  expect(hourly[0]?.runs?.times.at(-1)).toBe('2030-04-15T23:46:00.000Z');
  expect(runs(6).map((item) => item.runs)).toEqual(Array.from({ length: 8 }, () => undefined));
});

it('shows only runs still to come, and none for a cron that is off', () => {
  const daily = { ...cron, nextRunAt: '2030-04-13T09:00:00.000Z' };

  expect(planned({ crons: [daily] }, '2030-04-13', '2030-04-15').map((item) => item.at)).toEqual([
    '2030-04-14T09:00:00.000Z',
  ]);
  expect(planned({ crons: [{ ...daily, enabled: false }] }, '2030-04-13', '2030-04-15')).toEqual(
    [],
  );
});

it('keeps every run of a cron at the shortest interval, a whole day of them', () => {
  const busy = {
    ...cron,
    schedule: { kind: 'interval' as const, every: 5, unit: 'minutes' as const },
    nextRunAt: '2030-04-15T00:00:00.000Z',
  };

  expect(
    scheduledRuns(busy, new Date('2030-04-14T23:59:00Z'), new Date('2030-04-16T00:00:00Z')),
  ).toHaveLength(288);
});
