import { expect, it } from 'bun:test';

import type { Ticket } from '@visor/shared/types';

import { activityContent } from './activities';

const ticket = (patch: Partial<Ticket>): Ticket => ({
  key: 'PROJ-7',
  source: 'local',
  kind: 'coding',
  summary: 'Add phone pushes',
  description: '',
  conversationId: 'conversation-7',
  mode: 'manual',
  status: 'running',
  stage: 'review',
  stages: [
    { id: 'plan', name: 'Plan' },
    { id: 'implement', name: 'Implement' },
    { id: 'review', name: 'Review' },
  ],
  results: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...patch,
});

const started = Date.parse('2026-11-20T12:00:00Z');

it('describes a conversation as the Live Activity’s content state', () => {
  expect(activityContent(ticket({}), started)).toEqual({
    stage: 'Review',
    stageIndex: 2,
    stageCount: 3,
    status: 'running',
    detail: 'Review',
    startedAt: started / 1000,
  });

  expect(
    activityContent(ticket({ status: 'blocked', blocker: 'The build is red' }), started),
  ).toMatchObject({ status: 'blocked', detail: 'The build is red' });

  expect(
    activityContent(ticket({ status: 'waiting', question: 'Ship it?' }), started),
  ).toMatchObject({ status: 'question', detail: 'Ship it?' });

  expect(activityContent(ticket({ status: 'completed' }), started)).toMatchObject({
    status: 'done',
    detail: 'Done',
  });
});

it('clips a long blocker to what a Live Activity shows', () => {
  const { detail } = activityContent(
    ticket({ status: 'blocked', blocker: 'The build is red. '.repeat(400) }),
    started,
  );

  expect(detail.length).toBe(300);
  expect(detail.startsWith('The build is red.')).toBe(true);
});

it('shows a chat as one stage called Working', () => {
  expect(
    activityContent(ticket({ kind: 'chat', stage: 'research', stages: [] }), started),
  ).toMatchObject({ stage: 'Working', stageIndex: 0, stageCount: 1, detail: 'Working' });
});
