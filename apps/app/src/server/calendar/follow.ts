import { parseDate, parseDateTime, toCalendarDateTime, toZoned } from '@internationalized/date';
import type { CalendarEvent } from '@visor/shared/calendar/calendar';

/**
 * Where a run scheduled once beside an event goes when the event moves, so "30 minutes before"
 * stays 30 minutes before. `at` is wall-clock time in the run's zone. Nothing moves when the event
 * keeps its start or changes between all-day and timed.
 */
export const movedRun = (
  at: string,
  timeZone: string,
  before: CalendarEvent['time'],
  after: CalendarEvent['time'],
) => {
  const local = parseDateTime(at);

  if (before.kind === 'all-day' && after.kind === 'all-day') {
    const days = parseDate(after.startDate).compare(parseDate(before.startDate));

    return days ? local.add({ days }).toString().slice(0, 16) : undefined;
  }

  if (before.kind === 'timed' && after.kind === 'timed') {
    const milliseconds = Date.parse(after.start) - Date.parse(before.start);

    return milliseconds
      ? toCalendarDateTime(toZoned(local, timeZone).add({ milliseconds })).toString().slice(0, 16)
      : undefined;
  }

  return undefined;
};
