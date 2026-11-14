import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { CalendarEventInputSchema, CalendarRangeSchema } from '@visor/shared/calendar';

import { CronsDoc } from '@/server/crons/documents';
import { BoardDoc } from '@/server/workflow/documents';

import { calendarRangeInstants } from './actions';
import { CALENDAR_OWNER, calendarDraft, openCalendarFixture } from './calendar.fixture';

// A well-formed id that no to-do has.
const MISSING_TODO = 'todo-00000000-0000-4000-8000-000000000000';
const CHAT_KEY = 'chat-00000000-0000-4000-8000-000000000000';

const cleanups: (() => Promise<void>)[] = [];
const range = { start: '2026-03-08', end: '2026-03-09', timeZone: 'America/New_York' };

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

test('CRUD persists detached events, requires revisions, and never schedules or starts work', async () => {
  const { actions, harness, root, close } = await openCalendarFixture();

  cleanups.push(close);

  const created = await actions.createCalendarEvent({
    ...calendarDraft,
    links: {
      todoIds: [MISSING_TODO],
      conversationKeys: [CHAT_KEY],
      urls: ['https://example.test/notes'],
    },
  });

  expect(created).not.toHaveProperty('owner');
  expect(created.revision).toBe(0);
  expect(await actions.listTodoCalendarEvents(MISSING_TODO)).toEqual([created]);
  expect(await actions.listCalendarEvents(range)).toEqual([created]);

  const races = await Promise.allSettled([
    actions.editCalendarEvent(created.id, { ...calendarDraft, title: 'First', revision: 0 }),
    actions.editCalendarEvent(created.id, { ...calendarDraft, title: 'Second', revision: 0 }),
  ]);

  expect(races.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(races.filter((result) => result.status === 'rejected')).toHaveLength(1);

  const edited = await actions.getCalendarEvent(created.id);

  expect(edited.revision).toBe(1);
  expect(edited.links).toBeUndefined();
  expect(structuredClone(created).links?.todoIds).toEqual([MISSING_TODO]);
  expect(await actions.listTodoCalendarEvents(MISSING_TODO)).toEqual([]);
  await expect(actions.deleteCalendarEvent(created.id, { revision: 0 })).rejects.toThrow('changed');
  expect(await actions.deleteCalendarEvent(created.id, { revision: 1 })).toEqual({ deleted: true });
  expect(await actions.listCalendarEvents(range)).toEqual([]);
  await expect(actions.getCalendarEvent(created.id)).rejects.toThrow('not found');
  expect((await harness.snapshot(CronsDoc, root.id, BACKGROUND_CONTEXT))?.crons ?? {}).toEqual({});
  expect((await harness.snapshot(BoardDoc, root.id, BACKGROUND_CONTEXT))?.tickets ?? {}).toEqual(
    {},
  );
});

test('prototype names and malformed event IDs fail safely at the action boundary', async () => {
  const { actions, close } = await openCalendarFixture();

  cleanups.push(close);

  const event = await actions.createCalendarEvent(calendarDraft);

  for (const id of [
    '__proto__',
    'constructor',
    'toString',
    '',
    'event-invalid',
    `${event.id}/edit`,
  ]) {
    await expect(actions.getCalendarEvent(id)).rejects.toMatchObject({
      code: 'invalid-request',
      message: 'Calendar event not found.',
    });
    await expect(
      actions.editCalendarEvent(id, { ...calendarDraft, revision: 0 }),
    ).rejects.toMatchObject({ code: 'invalid-request', message: 'Calendar event not found.' });
    await expect(actions.deleteCalendarEvent(id, { revision: 0 })).rejects.toMatchObject({
      code: 'invalid-request',
      message: 'Calendar event not found.',
    });
  }

  expect(await actions.getCalendarEvent(event.id)).toEqual(event);
  expect(await actions.listCalendarEvents(range)).toEqual([event]);
});

test('event reads and writes enforce source ownership', async () => {
  const { actions, close } = await openCalendarFixture();
  const other = { ...CALENDAR_OWNER, id: 'other-owner' };

  cleanups.push(close);

  const event = await actions.createCalendarEvent({
    ...calendarDraft,
    links: { todoIds: [MISSING_TODO], conversationKeys: [CHAT_KEY] },
  });

  expect(await actions.listCalendarEvents(range, other)).toEqual([]);
  expect(await actions.listTodoCalendarEvents(MISSING_TODO, other)).toEqual([]);
  await expect(actions.getCalendarEvent(event.id, other)).rejects.toThrow('not found');
  await expect(
    actions.editCalendarEvent(event.id, { ...calendarDraft, revision: 0 }, other),
  ).rejects.toThrow('not found');
  await expect(actions.deleteCalendarEvent(event.id, { revision: 0 }, other)).rejects.toThrow(
    'not found',
  );
  expect(await actions.getCalendarEvent(event.id)).toEqual(event);
});

test('ranges use exclusive overlap, date-only all-day events, and DST-aware midnight boundaries', async () => {
  const { actions, close } = await openCalendarFixture();

  cleanups.push(close);
  expect(calendarRangeInstants(range)).toEqual({
    start: '2026-03-08T05:00:00.000Z',
    end: '2026-03-09T04:00:00.000Z',
  });
  expect(calendarRangeInstants({ ...range, start: '2026-11-01', end: '2026-11-02' })).toEqual({
    start: '2026-11-01T04:00:00.000Z',
    end: '2026-11-02T05:00:00.000Z',
  });

  const allDay = await actions.createCalendarEvent(calendarDraft);

  const spanning = await actions.createCalendarEvent({
    ...calendarDraft,
    time: { kind: 'all-day', startDate: '2026-03-01', endDate: '2026-03-10' },
  });

  const timed = await actions.createCalendarEvent({
    ...calendarDraft,
    time: {
      kind: 'timed',
      start: '2026-03-09T03:00:00.000Z',
      end: '2026-03-09T04:00:00.000Z',
      timeZone: 'America/New_York',
    },
  });

  await actions.createCalendarEvent({
    ...calendarDraft,
    time: {
      kind: 'timed',
      start: '2026-03-08T04:00:00.000Z',
      end: '2026-03-08T05:00:00.000Z',
      timeZone: 'UTC',
    },
  });
  await actions.createCalendarEvent({
    ...calendarDraft,
    time: {
      kind: 'timed',
      start: '2026-03-09T04:00:00.000Z',
      end: '2026-03-09T05:00:00.000Z',
      timeZone: 'UTC',
    },
  });

  expect((await actions.listCalendarEvents(range)).map((event) => event.id).sort()).toEqual(
    [allDay.id, spanning.id, timed.id].sort(),
  );
});

test('wire schemas reject malformed times, dates, links, and unbounded reads', () => {
  for (const time of [
    { kind: 'all-day', startDate: '2026-02-30', endDate: '2026-03-02' },
    { kind: 'all-day', startDate: '2026-03-08', endDate: '2026-03-08' },
    {
      kind: 'timed',
      start: '2026-03-08T05:00:00-05:00',
      end: '2026-03-08T11:00:00.000Z',
      timeZone: 'UTC',
    },
    {
      kind: 'timed',
      start: '2026-02-30T05:00:00.000Z',
      end: '2026-03-08T11:00:00.000Z',
      timeZone: 'UTC',
    },
    {
      kind: 'timed',
      start: '2026-03-08T05:00:00.000Z',
      end: '2026-03-08T04:00:00.000Z',
      timeZone: 'UTC',
    },
    {
      kind: 'timed',
      start: '2026-03-08T05:00:00.000Z',
      end: '2026-03-08T11:00:00.000Z',
      timeZone: 'Not/AZone',
    },
  ]) {
    expect(CalendarEventInputSchema.safeParse({ ...calendarDraft, time }).success).toBe(false);
  }

  for (const urls of [
    ['javascript:alert(1)'],
    ['file:///private/file'],
    ['https://user:secret@example.test/'],
    Array(21).fill('https://example.test/'),
  ]) {
    expect(CalendarEventInputSchema.safeParse({ ...calendarDraft, links: { urls } }).success).toBe(
      false,
    );
  }

  expect(
    CalendarEventInputSchema.safeParse({
      ...calendarDraft,
      links: { todoIds: [MISSING_TODO, MISSING_TODO] },
    }).success,
  ).toBe(false);
  expect(CalendarEventInputSchema.safeParse({ ...calendarDraft, enabled: true }).success).toBe(
    false,
  );
  expect(CalendarRangeSchema.safeParse({ ...range, end: '2028-01-01' }).success).toBe(false);
  expect(CalendarRangeSchema.safeParse({ ...range, end: range.start }).success).toBe(false);
});
