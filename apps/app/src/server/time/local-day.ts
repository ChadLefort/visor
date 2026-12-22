import { fromDate, toCalendarDate } from '@internationalized/date';
import { localTimeZone } from '@visor/shared/time/time-zone';

export const localDay = (now: number, timeZone = localTimeZone()) =>
  toCalendarDate(fromDate(new Date(now), timeZone)).toString();
