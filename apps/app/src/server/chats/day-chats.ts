// Features that keep one chat a day (the heartbeat, Home Assistant's voice and daily crons) name
// days and remember them the same way.
import { fromDate, toCalendarDate } from '@internationalized/date';

const KEPT_DAYS = 14;

export const machineTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const localDay = (now: number, timeZone = machineTimeZone()) =>
  toCalendarDate(fromDate(new Date(now), timeZone)).toString();

export const linkDayChat = (days: Record<string, string>, day: string, chat: string) => {
  days[day] = chat;

  for (const old of Object.keys(days).sort().slice(0, -KEPT_DAYS)) delete days[old];
};
