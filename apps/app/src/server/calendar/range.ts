import { parseDate } from '@internationalized/date';
import type { CalendarRange } from '@visor/shared/calendar';

export const calendarRangeInstants = (range: CalendarRange) => ({
  start: parseDate(range.start).toDate(range.timeZone).toISOString(),
  end: parseDate(range.end).toDate(range.timeZone).toISOString(),
});
