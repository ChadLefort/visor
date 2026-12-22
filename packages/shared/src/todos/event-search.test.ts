import { expect, it } from 'bun:test';

import { fromDate, toCalendarDate } from '@internationalized/date';

import { localTimeZone } from '../time/time-zone';
import { eventSearch } from './event-search';

it("opens a timed event on the owner's day, as the calendar reads it", () => {
  for (const start of [
    '2030-04-15T00:30:00.000Z',
    '2030-04-15T12:00:00.000Z',
    '2030-04-15T23:30:00.000Z',
    '2030-12-31T23:59:00.000Z',
  ]) {
    const day = toCalendarDate(fromDate(new Date(start), localTimeZone())).toString();

    expect(eventSearch({ id: 'event-1', start, allDay: false })).toEqual({
      event: 'event-1',
      date: day,
    });
  }
});

it('opens an all-day event on the day it gives', () => {
  expect(eventSearch({ id: 'event-2', start: '2030-04-15', allDay: true })).toEqual({
    event: 'event-2',
    date: '2030-04-15',
  });
});
