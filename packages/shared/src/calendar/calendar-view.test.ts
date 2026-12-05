import { describe, expect, it } from 'bun:test';

import { parseDate } from '@internationalized/date';

import { calendarRange, chipTime, periodLabel, showsDay } from './calendar-view';

describe('calendar views', () => {
  it('covers six Monday weeks for a month, a Monday week, and seven days from an agenda day', () => {
    const date = parseDate('2026-12-04');

    const covers = (view: 'month' | 'week' | 'agenda') => {
      const { start, end } = calendarRange(date, view);

      return [start.toString(), end.toString()];
    };

    expect(covers('month')).toEqual(['2026-11-30', '2027-01-11']);
    expect(covers('week')).toEqual(['2026-11-30', '2026-12-07']);
    expect(covers('agenda')).toEqual(['2026-12-04', '2026-12-11']);
  });

  it('shows a day when it falls in the month, or in the week or agenda days', () => {
    const today = parseDate('2026-12-04');

    expect(showsDay(today, parseDate('2026-12-20'), 'month')).toBe(true);
    expect(showsDay(today, parseDate('2026-11-30'), 'month')).toBe(false);
    expect(showsDay(today, parseDate('2026-12-06'), 'week')).toBe(true);
    expect(showsDay(today, parseDate('2026-12-20'), 'week')).toBe(false);
    expect(showsDay(today, parseDate('2026-12-01'), 'agenda')).toBe(true);
  });

  it('titles a month by name and a week or agenda by the days it covers', () => {
    expect(periodLabel(parseDate('2026-11-07'), 'month')).toBe('November 2026');
    expect(periodLabel(parseDate('2026-11-07'), 'week')).toBe('Nov 2 to 8, 2026');
    expect(periodLabel(parseDate('2026-11-27'), 'agenda')).toBe('Nov 27 to Dec 3, 2026');
    expect(periodLabel(parseDate('2026-12-30'), 'week')).toBe('Dec 28, 2026 to Jan 3, 2027');
  });

  it('gives chips a short time in the zone, and none without a start or for a continuing event', () => {
    expect(chipTime('2030-04-15T09:00:00.000Z', false, 'UTC')).toBe('9a');
    expect(chipTime('2030-04-15T13:30:00.000Z', false, 'UTC')).toBe('1:30p');
    expect(chipTime('2030-04-15T00:05:00.000Z', false, 'UTC')).toBe('12:05a');
    expect(chipTime('2030-04-15T13:00:00.000Z', false, 'America/New_York')).toBe('9a');
    expect(chipTime('2030-04-15T09:00:00.000Z', true, 'UTC')).toBeUndefined();
    expect(chipTime(undefined, false, 'UTC')).toBeUndefined();
  });
});
