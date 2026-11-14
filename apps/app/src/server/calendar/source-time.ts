import { parseDate } from '@internationalized/date';
import type { HomeCalendarEvent } from '@visor/shared/calendar-sources';

/** A start or end as Google and Home Assistant give it: an instant, or a date for all day. */
type SourceTime = { dateTime?: string; date?: string };

const instant = (value: string | undefined) => {
  const at = value ? Date.parse(value) : Number.NaN;

  return Number.isFinite(at) ? new Date(at).toISOString() : undefined;
};

/**
 * When another calendar's event happens. An end before its start becomes the start, or the next
 * day for an all-day event, whose end is exclusive. None without a start Visor can read.
 */
export const sourceEventTime = (
  start: SourceTime | undefined,
  end: SourceTime | undefined,
): HomeCalendarEvent['time'] | undefined => {
  const startAt = instant(start?.dateTime);

  if (startAt) {
    const endAt = instant(end?.dateTime);

    return { kind: 'timed', start: startAt, end: endAt && endAt > startAt ? endAt : startAt };
  }

  const startDate = start?.date;

  if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return undefined;

  const endDate = end?.date;
  const next = parseDate(startDate).add({ days: 1 }).toString();

  return { kind: 'all-day', startDate, endDate: endDate && endDate > startDate ? endDate : next };
};
