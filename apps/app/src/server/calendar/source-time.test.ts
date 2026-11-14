import { expect, it } from 'bun:test';

import { sourceEventTime } from './source-time';

it('reads a timed event as instants, ending no earlier than it starts', () => {
  expect(
    sourceEventTime({ dateTime: '2026-11-11T09:00:00-05:00' }, { dateTime: '2026-11-11T08:00Z' }),
  ).toEqual({ kind: 'timed', start: '2026-11-11T14:00:00.000Z', end: '2026-11-11T14:00:00.000Z' });
});

it('gives an all-day event without a later end the next day as its exclusive end', () => {
  expect(sourceEventTime({ date: '2026-11-11' }, undefined)).toEqual({
    kind: 'all-day',
    startDate: '2026-11-11',
    endDate: '2026-11-12',
  });
  expect(sourceEventTime({ date: '2026-11-11' }, { date: '2026-11-14' })).toEqual({
    kind: 'all-day',
    startDate: '2026-11-11',
    endDate: '2026-11-14',
  });
});

it('reads nothing without a start it understands', () => {
  expect(sourceEventTime(undefined, { date: '2026-11-12' })).toBeUndefined();
  expect(sourceEventTime({ dateTime: 'soon' }, undefined)).toBeUndefined();
  expect(sourceEventTime({ date: 'Nov 11' }, undefined)).toBeUndefined();
});
