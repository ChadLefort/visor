import { describe, expect, test } from 'bun:test';

import type { Point } from '../cards/graph';
import { plotAt, sensorDomain, sensorMarks, sensorScale, sensorStats } from './sensor';

// 7:42 PM local, with readings every half hour back to 8 PM yesterday.
const NOW = new Date(2026, 10, 12, 19, 42);

const at = (hours: number, minutes = 0) => new Date(2026, 10, 12, hours, minutes).getTime() / 1000;

const DAY: Point[] = [
  [at(-4), 68.5],
  [at(0, 20), 69],
  [at(6), 70.4],
  [at(10, 40), 73.2],
  [at(19, 30), 70.3],
];

describe("a sensor's low, high and average", () => {
  test("over a day are today's, with their times, and the average is the day's", () => {
    expect(sensorStats(DAY, '24h', NOW)).toEqual([
      { label: 'Low today', value: 69, note: expect.stringMatching(/^at 12:20/) },
      { label: 'High today', value: 73.2, note: expect.stringMatching(/^at 10:40/) },
      { label: 'Average', value: 70.3, note: '24 hours' },
    ]);
  });

  test('just after midnight, with nothing yet today, are the whole day without "today"', () => {
    const early = sensorStats(DAY.slice(0, 1), '24h', new Date(2026, 10, 13, 0, 5));

    expect(early?.map(({ label }) => label)).toEqual(['Low', 'High', 'Average']);
  });

  test("over 7 days are the range's, with their dates", () => {
    const stats = sensorStats(DAY, '7', NOW);

    expect(stats?.[0]).toEqual({ label: 'Low', value: 68.5, note: expect.stringContaining('11') });
    expect(stats?.[2]?.note).toBe('7 days');
    expect(sensorStats([], '7', NOW)).toBeUndefined();
  });
});

describe("a sensor's graph", () => {
  test('spans round numbers past its readings, with a grid line each step', () => {
    expect(sensorScale(DAY)).toEqual({ low: 68, high: 74, ticks: [68, 70, 72, 74] });
    // A flat reading still gets a band.
    expect(
      sensorScale([
        [0, 50],
        [1, 50],
      ]),
    ).toEqual({ low: 49, high: 51, ticks: [49, 50, 51] });
    expect(
      sensorScale([
        [0, 40.1],
        [1, 40.3],
      ]).ticks,
    ).toEqual([40.1, 40.2, 40.3]);
  });

  test('runs from the range back from now, a point at its share of the span', () => {
    const domain = sensorDomain(DAY, '24h', NOW.getTime());

    expect(domain.end - domain.start).toBe(24 * 3600);
    expect(plotAt([domain.end, 74], domain)).toEqual({ x: 1, y: 0 });
    expect(plotAt([domain.start, 68], domain)).toEqual({ x: 0, y: 1 });
  });

  test('marks every four hours over a day, each day over a week, ending at Now', () => {
    const day = sensorMarks(sensorDomain(DAY, '24h', NOW.getTime()), '24h');

    expect(day.at(-1)).toEqual({ x: 1, text: 'Now' });
    expect(day.map(({ text }) => text)).toContain('12 AM');
    expect(day).toHaveLength(7);

    const week = sensorMarks(sensorDomain(DAY, '7', NOW.getTime()), '7');

    expect(week).toHaveLength(8);
    expect(week.every(({ x }, index) => index === 0 || x > (week[index - 1]?.x ?? 0))).toBe(true);
    expect(sensorMarks(sensorDomain(DAY, '30', NOW.getTime()), '30').length).toBeLessThanOrEqual(7);
  });
});
