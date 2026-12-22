import { hitTimelineBlock } from '@visor/frame-shared/layout/cards';
import type { FrameToday } from '@visor/frame-shared/wire/frame';

import { hourText } from '../weather/forecast';
import { todaysEvents } from './agenda';

// Kept out of `agenda.ts`, which the idle page's widgets load first, so the forecast's helpers stay
// in the dashboard's chunk.

type Event = FrameToday['events'][number];

const HOUR = 3_600_000;

const DAY = 24 * HOUR;

const UNTIMED = HOUR / 2;

export const nextUp = (events: readonly Event[], now: number) => {
  const timed = todaysEvents(events, now).filter((event) => !event.allDay);

  return { next: timed[0], then: timed[1], allDay: events.filter((event) => event.allDay) };
};

/**
 * Sunlight around now from the next sunrise and sunset: a sunset before the sunrise means the sun
 * is up, so today's light runs from a day before that sunrise, and tomorrow's from it.
 */
const daylight = (sunrise: string | undefined, sunset: string | undefined) => {
  if (!sunrise || !sunset) return [];

  const rise = Date.parse(sunrise);
  const set = Date.parse(sunset);

  return set < rise
    ? [
        [rise - DAY, set],
        [rise, set + DAY],
      ]
    : [[rise, set]];
};

export const dayLine = (
  events: readonly Event[],
  now: number,
  sunrise?: string,
  sunset?: string,
) => {
  const hour = new Date(now);

  hour.setMinutes(0, 0, 0);

  const start = hour.getTime() - HOUR;
  const end = start + 12 * HOUR;

  const at = (time: number) =>
    ((Math.min(Math.max(time, start), end) - start) / (end - start)) * 100;

  const blocks = events
    .flatMap((event) => {
      if (event.allDay) return [];

      const from = Date.parse(event.start);
      const to = event.end ? Date.parse(event.end) : from + UNTIMED;

      return to > start && from < end
        ? [{ id: event.id, title: event.title, left: at(from), width: at(to) - at(from) }]
        : [];
    })
    .sort((a, b) => a.left - b.left);

  const hours = Array.from({ length: 11 }, (_, index) => start + (index + 1) * HOUR)
    .filter((time) => new Date(time).getHours() % 2 === 0)
    .map((time) => ({ left: at(time), text: hourText(new Date(time)) }));

  const sun = daylight(sunrise, sunset);
  const nights: { left: number; width: number }[] = [];
  let cursor = start;

  for (const [from = start, to = start] of sun) {
    if (from > cursor) nights.push({ left: at(cursor), width: at(from) - at(cursor) });

    cursor = Math.max(cursor, to);
  }

  if (sun.length && cursor < end) nights.push({ left: at(cursor), width: 100 - at(cursor) });

  const dark = nights.filter((night) => night.width > 0);

  return {
    now: at(now),
    blocks,
    hours,
    nights: dark,
    dusk: dark.find((night) => night.left > 0)?.left,
  };
};

export const hitDayLine = (
  blocks: readonly { id: string; left: number; width: number }[],
  x: number,
  y: number,
  width: number,
) =>
  hitTimelineBlock(
    blocks.map(({ id, left, width: span }) => ({
      id,
      from: left / 100,
      to: (left + span) / 100,
    })),
    x,
    y,
    width,
  );
