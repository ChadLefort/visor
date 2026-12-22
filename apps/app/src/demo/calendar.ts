import { fromAbsolute, toCalendarDate } from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';
import { localTimeZone } from '@visor/shared/time/time-zone';

export const MINUTE = 60_000;

export type DemoTime = { dateTime?: string; date?: string; timeZone?: string };

export type DemoClock = {
  timeZone: string;
  date: CalendarDate;
  at: (minutes: number) => string;
};

export const demoClock = (startedAt: number): DemoClock => {
  const timeZone = localTimeZone();

  return {
    timeZone,
    date: toCalendarDate(fromAbsolute(startedAt, timeZone)),
    at: (minutes) => new Date(startedAt + minutes * MINUTE).toISOString(),
  };
};

const instant = ({ dateTime, date }: DemoTime) => Date.parse(dateTime ?? date ?? '');

export const eventsBetween = <Event extends { start: DemoTime; end: DemoTime }>(
  events: Event[],
  from: number,
  to: number,
) => events.filter((event) => instant(event.start) < to && instant(event.end) > from);
