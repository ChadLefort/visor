// Features that keep one chat a day (the heartbeat, Home Assistant's voice and daily crons) name
// days and remember them the same way.
import { fromDate, toCalendarDate } from '@internationalized/date';

/** How many days of chats a feature remembers. */
const KEPT_DAYS = 14;

/** The zone Visor runs in, which days fall in until the owner picks another. */
export const machineTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The owner's calendar day, like 2026-10-24, so each day gets its own chat. */
export const localDay = (now: number, timeZone = machineTimeZone()) =>
  toCalendarDate(fromDate(new Date(now), timeZone)).toString();

/** Records `chat` as `day`'s chat and forgets the oldest days past the ones kept. */
export const linkDayChat = (days: Record<string, string>, day: string, chat: string) => {
  days[day] = chat;

  for (const old of Object.keys(days).sort().slice(0, -KEPT_DAYS)) delete days[old];
};
