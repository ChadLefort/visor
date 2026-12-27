import type { FrameToday } from '@visor/frame-shared/wire/frame';

type Event = FrameToday['events'][number];

const HOUR = 3_600_000;

export const todaysEvents = (events: readonly Event[], now: number) =>
  events
    .filter((event) => event.allDay || event.end === undefined || Date.parse(event.end) > now)
    .sort((a, b) =>
      a.allDay === b.allDay ? Date.parse(a.start) - Date.parse(b.start) : a.allDay ? 1 : -1,
    );

export const startsSoon = (event: Event, now: number) => {
  const start = Date.parse(event.start);

  return !event.allDay && start > now && start - now <= 3 * HOUR;
};
