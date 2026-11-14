import { expect, it } from 'bun:test';

import { changeAllDay, eventDraft, eventInput, eventProblems, moveStart } from './event-draft';
import { fixtureEvent } from './event.fixture';

it('round trips timed events and preserves links', () => {
  const draft = eventDraft('2030-04-15', 'America/New_York', fixtureEvent);

  expect(draft.start).toBe('2030-04-15T09:00');
  expect(eventInput(draft)).toMatchObject({
    title: fixtureEvent.title,
    time: fixtureEvent.time,
    links: fixtureEvent.links,
  });
});

it('uses inclusive last day in the form and exclusive dates on the wire', () => {
  const draft = changeAllDay(eventDraft('2030-04-15', 'America/New_York'), true);
  const input = eventInput({ ...draft, title: 'Day off' });

  expect(input?.time).toEqual({ kind: 'all-day', startDate: '2030-04-15', endDate: '2030-04-16' });
  expect(eventDraft('2030-04-15', 'UTC', { ...fixtureEvent, ...input }).end).toBe('2030-04-15');
});

it('rejects reversed dates, unsafe links and invalid time zones', () => {
  const draft = eventDraft('2030-04-15', 'UTC', fixtureEvent);

  expect(eventInput({ ...draft, end: '2030-04-15T08:00' })).toBeUndefined();
  expect(eventInput({ ...draft, urls: 'javascript:alert(1)' })).toBeUndefined();
  expect(eventInput({ ...draft, urls: 'https://user:password@example.com' })).toBeUndefined();
  expect(eventInput({ ...draft, timeZone: 'Not/AZone' })).toBeUndefined();
  expect(eventInput({ ...draft, title: ' ' })).toBeUndefined();
});

it('rejects ambiguous and nonexistent daylight-saving wall times', () => {
  const draft = eventDraft('2030-04-15', 'UTC', fixtureEvent);

  expect(
    eventInput({
      ...draft,
      timeZone: 'America/New_York',
      start: '2030-03-10T02:30',
      end: '2030-03-10T04:00',
    }),
  ).toBeUndefined();
  expect(
    eventInput({
      ...draft,
      timeZone: 'America/New_York',
      start: '2030-11-03T01:30',
      end: '2030-11-03T04:00',
    }),
  ).toBeUndefined();
});

it('keeps the length when the start moves, across days and for all-day events', () => {
  const timed = eventDraft('2030-04-15', 'UTC');

  expect(moveStart({ ...timed, end: '2030-04-15T10:30' }, '2030-04-16T23:00')).toMatchObject({
    start: '2030-04-16T23:00',
    end: '2030-04-17T00:30',
  });

  const days = changeAllDay(eventDraft('2030-04-15', 'UTC'), true);

  expect(moveStart({ ...days, end: '2030-04-17' }, '2030-05-01')).toMatchObject({
    start: '2030-05-01',
    end: '2030-05-03',
  });
});

it('puts an end before its start and bad links on their own fields', () => {
  const draft = { ...eventDraft('2030-04-15', 'UTC'), end: '2030-04-15T08:00' };

  expect(eventProblems(draft)).toEqual({ end: 'Ends before it starts.', urls: undefined });
  expect(eventProblems({ ...draft, end: '2030-04-15T11:00', urls: 'ftp://example.com' })).toEqual({
    end: undefined,
    urls: 'Use distinct http or https links, one per line.',
  });
});
