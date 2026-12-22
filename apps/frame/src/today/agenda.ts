import type { FrameToday } from '@visor/frame-shared/wire/frame';

type Event = FrameToday['events'][number];

const HOUR = 3_600_000;

/**
 * Today's events still on, timed ones in start order and all-day ones after. One goes at its `end`;
 * one without an end stays until Visor drops it from the section.
 */
export const todaysEvents = (events: readonly Event[], now: number) =>
  events
    .filter((event) => event.allDay || event.end === undefined || Date.parse(event.end) > now)
    .sort((a, b) =>
      a.allDay === b.allDay ? Date.parse(a.start) - Date.parse(b.start) : a.allDay ? 1 : -1,
    );

/** The next timed event that starts within three hours, for an "in 1 h 48 m". */
export const startsSoon = (event: Event, now: number) => {
  const start = Date.parse(event.start);

  return !event.allDay && start > now && start - now <= 3 * HOUR;
};
