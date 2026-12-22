import { expect, it } from 'bun:test';

import { getLocalTimeZone } from '@internationalized/date';

import { MAX_LINKS } from './planning-links';
import { dueLabel, todoDateTime, todoDueAt } from './todo-dates';
import { todoDraft, todoDraftProblem, todoInput } from './todo-draft';
import { groupTodos } from './todo-groups';
import { todo } from './todo.fixture';

const movedTo = (zone: string, check: () => void) => {
  const before = process.env.TZ;

  process.env.TZ = 'Asia/Tokyo';
  getLocalTimeZone();

  try {
    process.env.TZ = zone;
    check();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
};

it('round trips todo metadata without losing links or repeats', () => {
  const original = {
    ...todo,
    dueAt: '2026-07-14T13:00:00.000Z',
    timeZone: 'America/New_York',
    repeat: { kind: 'weekly' as const, days: [2, 4], times: ['09:00'] },
    conversationKeys: ['PROJ-123'],
    urls: ['https://github.com/example/repo/pull/4'],
    ticket: 'PROJ-7',
    project: '/work/app',
    start: { workflow: 'build', model: { provider: 'fixture', modelId: 'fixture' } },
  };

  const draft = todoDraft(original);

  expect(draft.due).toBe('2026-07-14T09:00');
  expect(todoDraftProblem(draft)).toBeUndefined();
  expect(todoInput(draft)).toMatchObject({
    dueAt: original.dueAt,
    timeZone: original.timeZone,
    repeat: original.repeat,
    conversationKeys: original.conversationKeys,
    urls: original.urls,
    ticket: original.ticket,
    project: original.project,
    start: original.start,
  });
});

it('validates repeats, links, zones and real wall times before saving', () => {
  const draft = todoDraft(todo);

  const links = 'Use distinct http or https links, one per line, without usernames or passwords.';
  const when = 'Choose a valid date, time and time zone.';

  expect(todoDraftProblem({ ...draft, title: '   ' })).toBe('Give the todo a title.');
  // The title field stops at 300 characters, so this one never reaches a person.
  expect(todoDraftProblem({ ...draft, title: 'x'.repeat(301) })).toBeString();
  expect(
    todoDraftProblem({ ...draft, repeat: { kind: 'weekly', days: [1], times: ['09:00'] } }),
  ).toContain('due date');
  expect(todoDraftProblem({ ...draft, urlsText: 'javascript:alert(1)' })).toBe(links);
  expect(todoDraftProblem({ ...draft, urlsText: 'https://user:secret@example.com' })).toBe(links);
  expect(todoDraftProblem({ ...draft, conversationKeys: ['not-a-conversation'] })).toBe(
    `Choose up to ${MAX_LINKS} distinct conversations or tickets.`,
  );
  expect(todoDraftProblem({ ...draft, due: '2026-02-30T09:00', timeZone: 'UTC' })).toStartWith(
    when,
  );
  expect(
    todoDraftProblem({ ...draft, due: '2026-07-14T09:00', timeZone: 'Not/AZone' }),
  ).toStartWith(when);
  expect(
    todoDraftProblem({ ...draft, due: '2026-03-08T02:30', timeZone: 'America/New_York' }),
  ).toContain('daylight saving');
  expect(
    todoDraftProblem({ ...draft, due: '2026-11-01T01:30', timeZone: 'America/New_York' }),
  ).toContain('daylight saving');
});

it('clears dates and links deliberately while leaving ordinary capture simple', () => {
  const draft = todoDraft({
    ...todo,
    dueAt: '2026-07-14T09:00:00.000Z',
    timeZone: 'UTC',
    urls: ['https://example.com'],
  });

  const input = todoInput({ ...draft, due: '', urlsText: '' });

  expect(input.dueAt).toBeUndefined();
  expect(input.timeZone).toBeUndefined();
  expect(input.urls).toEqual([]);
  expect(todoDraftProblem(todoDraft(todo))).toBeUndefined();
});

it('links near-midnight dates to the browser calendar day rather than the UTC date', () => {
  movedTo('America/Los_Angeles', () =>
    expect(dueLabel({ ...todo, dueAt: '2026-07-15T02:00:00.000Z', timeZone: 'UTC' })).toMatchObject(
      { day: '2026-07-15', calendarDay: '2026-07-14' },
    ),
  );
});

it('gives a new todo the zone the computer is in now, though the zone was read before', () => {
  movedTo('Pacific/Honolulu', () => expect(todoDraft().timeZone).toBe('Pacific/Honolulu'));
});

it('groups todos by the day it is where the computer is now', () => {
  const lateToday = [{ dueAt: '2026-07-15T16:00:00.000Z' }];
  const now = new Date('2026-07-15T14:00:00.000Z');

  movedTo('Pacific/Honolulu', () =>
    expect(groupTodos(lateToday, undefined, now).today).toEqual(lateToday),
  );
});

it('uses the todo time zone for calendar days and only marks open todos overdue', () => {
  const due = { ...todo, dueAt: '2026-07-15T02:00:00.000Z', timeZone: 'America/Los_Angeles' };
  const before = new Date('2026-07-15T01:00:00.000Z');
  const after = new Date('2026-07-15T03:00:00.000Z');

  expect(dueLabel(due, before)).toMatchObject({
    day: '2026-07-14',
    label: 'Today',
    overdue: false,
  });
  expect(dueLabel(due, after)).toMatchObject({ label: 'Overdue · Today', overdue: true });
  expect(dueLabel({ ...due, completedAt: after.toISOString() }, after)?.overdue).toBe(false);
  expect(dueLabel(todo)).toBeUndefined();
  expect(todoDueAt(todoDateTime(due.dueAt, due.timeZone), due.timeZone)).toBe(due.dueAt);
});
