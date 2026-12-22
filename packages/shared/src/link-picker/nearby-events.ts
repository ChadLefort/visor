import { today } from '@internationalized/date';

import type { CalendarEvent, CalendarRange } from '../calendar/calendar';
import { EVENTS_AFTER, EVENTS_BEFORE } from '../search';
import { localTimeZone } from '../time/time-zone';
import { planningEvent } from '../todos/planning';

export const nearbyRange = (): CalendarRange => {
  const timeZone = localTimeZone();
  const day = today(timeZone);

  return {
    start: day.subtract({ days: EVENTS_BEFORE }).toString(),
    end: day.add({ days: EVENTS_AFTER }).toString(),
    timeZone,
  };
};

// Visor's own events, which are the ones that keep links, nearest to now first.
export const nearestEvents = (events: readonly CalendarEvent[], now = Date.now()) => {
  const distance = (start: string) => Math.abs(Date.parse(start) - now);

  return events.map(planningEvent).toSorted((a, b) => distance(a.start) - distance(b.start));
};
