import { expect, it } from 'bun:test';

import { boardCards, runtimeColumn } from '@visor/shared/tasks/task-board';

import { dashboard, generalTicket, task } from './test-fixtures';

it('has planning and runtime columns with execution state as the only runtime authority', () => {
  expect(runtimeColumn('waiting')).toBe('Review');
  expect(runtimeColumn('running')).toBe('In progress');
  expect(runtimeColumn('approval')).toBe('Review');
  expect(runtimeColumn('blocked')).toBe('Blocked');
  expect(runtimeColumn('stopped')).toBe('Blocked');
  expect(runtimeColumn('completed')).toBe('Done');
  expect(boardCards(dashboard)[0]?.column).toBe('Backlog');
  expect(
    boardCards({ ...dashboard, localTasks: [{ ...task, planning: 'ready' }] })[0]?.column,
  ).toBe('Ready');
});

it('deduplicates started tasks and Jira candidates', () => {
  const jira = {
    ...generalTicket,
    key: 'PROJ-123',
    source: 'jira' as const,
    kind: 'coding' as const,
    status: 'running' as const,
  };

  const cards = boardCards({
    ...dashboard,
    localTasks: [{ ...task, ticketKey: task.id, planning: 'backlog' }],
    tickets: [generalTicket, jira],
    jira: {
      candidates: [
        { key: 'PROJ-123', summary: 'Existing' },
        { key: 'PROJ-124', summary: 'Candidate' },
      ],
    },
  });

  expect(cards.map((card) => [card.id, card.column, card.source, card.kind])).toEqual([
    [task.id, 'Review', 'local', 'general'],
    ['PROJ-123', 'In progress', 'jira', 'coding'],
    ['PROJ-124', 'Ready', 'jira', 'coding'],
  ]);
  expect(cards[0]?.task?.id).toBe(task.id);
});

it('applies saved lane/order planning across sources while preserving real status and unpinned runtime defaults', () => {
  const other = {
    ...generalTicket,
    key: 'PROJ-123',
    source: 'jira' as const,
    kind: 'coding' as const,
    status: 'running' as const,
  };

  const cards = boardCards({
    ...dashboard,
    tickets: [generalTicket, other],
    boardPlanning: {
      revision: 2,
      columns: { [task.id]: 'Done' },
      order: { Done: [task.id], 'In progress': ['PROJ-123'] },
    },
  });

  expect(cards.find((card) => card.id === task.id)).toMatchObject({
    column: 'Done',
    defaultColumn: 'Review',
    ticket: { status: 'waiting' },
  });
  expect(
    boardCards({
      ...dashboard,
      tickets: [{ ...other, status: 'completed' }],
      boardPlanning: {
        revision: 2,
        columns: { [task.id]: 'Done' },
        order: { Done: [task.id], 'In progress': ['PROJ-123'] },
      },
    }).find((card) => card.id === 'PROJ-123')?.column,
  ).toBe('Done');
});

it('uses the same newest-first defaults when server and browser inputs arrive in different orders', () => {
  const older = {
    ...task,
    id: 'task-12345678-1234-4234-8234-123456789abd',
    createdAt: '2025-01-01T00:00:00.000Z',
  };

  expect(boardCards({ ...dashboard, localTasks: [older, task] }).map((card) => card.id)).toEqual([
    task.id,
    older.id,
  ]);
  expect(boardCards({ ...dashboard, localTasks: [task, older] }).map((card) => card.id)).toEqual([
    task.id,
    older.id,
  ]);
});

it('leaves a started task whose run is archived to the Archived list, not a card to start again', () => {
  const started = { ...task, ticketKey: task.id };

  expect(boardCards({ ...dashboard, localTasks: [{ ...started, archived: true }] })).toEqual([]);
  // A run that's gone, rather than archived, puts the card back to start again.
  expect(boardCards({ ...dashboard, localTasks: [started] }).map((card) => card.id)).toEqual([
    task.id,
  ]);
});
