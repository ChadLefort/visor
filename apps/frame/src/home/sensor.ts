import type { FrameSensorDays } from '@visor/shared/frame-devices';

import type { GraphDomain, Point } from '../cards/graph';
import type { IconName } from '../ui/Icon';
import { hourText, timeWithPeriod } from '../weather/forecast';

/** What a sensor's view graphs: its last day from the stream, or 7 or 30 days fetched for it. */
export type SensorRange = '24h' | FrameSensorDays;

export const SENSOR_RANGES: readonly { id: SensorRange; label: string }[] = [
  { id: '24h', label: '24 h' },
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
];

/** A sensor's look by its unit: temperature in blue, humidity in purple, the rest in the accent. */
export const sensorLook = (unit: string | undefined): { icon: IconName; tone: string } => {
  if (unit === '°F' || unit === '°C') return { icon: 'thermometer', tone: 'is-temperature' };

  if (unit === '%') return { icon: 'droplet', tone: 'is-humidity' };

  return { icon: 'gauge', tone: 'is-reading' };
};

// Made once, as the frame's formatters are, here rather than with the idle page's.
const shortWeekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

const shortWeekdayText = (date: Date) => shortWeekday.format(date);
const monthDayText = (date: Date) => monthDay.format(date);

const HOURS: Record<SensorRange, number> = { '24h': 24, 7: 7 * 24, 30: 30 * 24 };

const round = (value: number) => Math.round(value * 10) / 10;

const midnight = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate());

type Stat = { label: string; value: number; note: string };

const extreme = (points: readonly Point[], pick: (a: number, b: number) => boolean) =>
  points.reduce((best, point) => (pick(point[1], best[1]) ? point : best));

/**
 * The low, high and average under the big reading. Over the last day the low and high are today's,
 * since midnight, with the time each came; the average is the whole day's. Over 7 or 30 days, all
 * three are the range's, with the low's and high's dates. None without a reading.
 */
export const sensorStats = (
  points: readonly Point[],
  range: SensorRange,
  now: Date,
): Stat[] | undefined => {
  if (!points.length) return undefined;

  const start = midnight(now).getTime() / 1000;
  const today = range === '24h' ? points.filter(([time]) => time >= start) : [];
  const span = today.length ? today : points;
  const low = extreme(span, (a, b) => a < b);
  const high = extreme(span, (a, b) => a > b);
  const average = points.reduce((sum, [, value]) => sum + value, 0) / points.length;

  const at = (time: number) =>
    range === '24h'
      ? `at ${timeWithPeriod(new Date(time * 1000))}`
      : monthDayText(new Date(time * 1000));

  const word = today.length ? ' today' : '';

  return [
    { label: `Low${word}`, value: round(low[1]), note: at(low[0]) },
    { label: `High${word}`, value: round(high[1]), note: at(high[0]) },
    {
      label: 'Average',
      value: round(average),
      note: range === '24h' ? '24 hours' : `${range} days`,
    },
  ];
};

const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

/**
 * The graph's values from a round number under the lowest reading to one over the highest, and its
 * grid lines a round step apart, three to five of them.
 */
export const sensorScale = (points: readonly Point[]) => {
  const values = points.map(([, value]) => value);
  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  // A flat reading gets a band around it, so it draws across the middle.
  const pad = lowest === highest ? Math.max(Math.abs(lowest) * 0.04, 1) / 2 : 0;
  const low = lowest - pad;
  const high = highest + pad;
  const step = STEPS.find((each) => (high - low) / each <= 3) ?? STEPS.at(-1) ?? 1;
  const bottom = Math.floor(low / step) * step;
  const top = Math.ceil(high / step) * step;
  const lines = Math.round((top - bottom) / step) + 1;

  return {
    low: bottom,
    high: top,
    ticks: Array.from({ length: lines }, (_, index) => round(bottom + index * step)),
  };
};

/** The graph's span: the range back from now, whatever its first reading. */
export const sensorDomain = (points: readonly Point[], range: SensorRange, now: number) => {
  const end = Math.floor(now / 1000);
  const { low, high } = sensorScale(points);

  return { start: end - HOURS[range] * 3600, end, low, high } satisfies GraphDomain;
};

/** Where a point sits in the graph, as shares of its width and height from the top left. */
export const plotAt = ([time, value]: Point, domain: GraphDomain) => ({
  x: (time - domain.start) / (domain.end - domain.start || 1),
  y: 1 - (value - domain.low) / (domain.high - domain.low || 1),
});

// Each range's marks along the bottom: every four hours, each day, or every fifth day.
const MARKS: Record<SensorRange, { every: number; text: (date: Date) => string }> = {
  '24h': { every: 4 * 3600, text: hourText },
  7: { every: 86_400, text: shortWeekdayText },
  30: { every: 5 * 86_400, text: monthDayText },
};

/**
 * The times along the graph's foot, on the local hour or day, as shares of its width, ending in
 * Now; a mark crowding Now is left out.
 */
export const sensorMarks = (domain: GraphDomain, range: SensorRange) => {
  const { every, text } = MARKS[range];
  const first = new Date(domain.start * 1000);

  // From the first local midnight in the range, which a time zone's offset keeps off the UTC day.
  const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 1).getTime() / 1000;
  const marks: { x: number; text: string }[] = [];

  for (
    let at = day - Math.floor((day - domain.start) / every) * every;
    at < domain.end;
    at += every
  ) {
    const x = (at - domain.start) / (domain.end - domain.start);

    if (x >= 0 && x <= 0.92) marks.push({ x, text: text(new Date(at * 1000)) });
  }

  return [...marks, { x: 1, text: 'Now' }];
};
