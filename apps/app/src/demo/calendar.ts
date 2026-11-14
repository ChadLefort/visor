import {
  type CalendarDate,
  fromAbsolute,
  getLocalTimeZone,
  toCalendarDate,
} from '@internationalized/date';

export const MINUTE = 60_000;

export type DemoTime = { dateTime?: string; date?: string; timeZone?: string };

export type DemoClock = {
  timeZone: string;
  date: CalendarDate;
  /** The time `minutes` after the demo started, as an ISO string. */
  at: (minutes: number) => string;
};

/** The day the demo started in the local zone, and times counted from when it started. */
export const demoClock = (startedAt: number): DemoClock => {
  const timeZone = getLocalTimeZone();

  return {
    timeZone,
    date: toCalendarDate(fromAbsolute(startedAt, timeZone)),
    at: (minutes) => new Date(startedAt + minutes * MINUTE).toISOString(),
  };
};

const instant = ({ dateTime, date }: DemoTime) => Date.parse(dateTime ?? date ?? '');

/** The events that overlap `from` to `to`, as both calendar fixtures answer a range query. */
export const eventsBetween = <Event extends { start: DemoTime; end: DemoTime }>(
  events: Event[],
  from: number,
  to: number,
) => events.filter((event) => instant(event.start) < to && instant(event.end) > from);
