import { describe, expect, it } from 'bun:test';

import { parseDate } from '@internationalized/date';

import { calendarRange, chipTime, periodLabel, showsDay } from './calendar-view';
import chipTimes from './chip-time.fixtures.json';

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

  it.each(chipTimes)('gives a chip its short time: $name', ({ at, continues, timeZone, chip }) => {
    expect(chipTime(at, continues, timeZone)).toBe(chip);
  });
});
