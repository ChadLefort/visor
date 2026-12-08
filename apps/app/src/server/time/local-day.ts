import { fromDate, toCalendarDate } from '@internationalized/date';

// oxlint-disable-next-line visor/comments -- getLocalTimeZone caches its first answer
// Not `getLocalTimeZone`, which keeps its first answer for the life of the process, so a machine
// that moves zones names days by the new one.
export const machineTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const localDay = (now: number, timeZone = machineTimeZone()) =>
  toCalendarDate(fromDate(new Date(now), timeZone)).toString();
