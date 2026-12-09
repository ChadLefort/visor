import { expect, test } from 'bun:test';

import {
  FRAME_COMPASS_CASES,
  FRAME_MEASURE_CASES,
  FRAME_RAIN_CASES,
  FRAME_UV_CASES,
  FRAME_WEEK_CASES,
  FRAME_WIND_CASES,
  measureText,
  nextHours,
  rainHint,
  uvText,
  weekRange,
  weekShare,
  windText,
} from './frame-forecast';

test('takes the hours from the one under way', () => {
  const now = Date.UTC(2026, 10, 11, 7, 20);

  const hourly = Array.from({ length: 24 }, (_, hour) => ({
    at: new Date(Date.UTC(2026, 10, 11, hour)).toISOString(),
  }));

  expect(nextHours(hourly, now)).toEqual(hourly.slice(7, 19));
  expect(nextHours(hourly, now + 15 * 3_600_000)).toHaveLength(2);
});

test('says when rain gets likely in the next day', () => {
  for (const { name, now, hours, likely } of FRAME_RAIN_CASES) {
    const shows =
      likely === undefined
        ? undefined
        : likely === 'now'
          ? 'Rain likely now'
          : `Rain likely from ${Date.parse(likely)}`;

    expect({ name, shows: rainHint(hours, Date.parse(now), String) }).toEqual({ name, shows });
  }
});

test('names the wind on eight points, the UV index with its band, and a measure', () => {
  for (const [bearing, shows] of FRAME_COMPASS_CASES) {
    const wind = windText({ windSpeed: 0, windUnit: '', windBearing: bearing });

    expect({ bearing, wind }).toEqual({ bearing, wind: `0 ${shows}` });
  }

  for (const { shows, ...wind } of FRAME_WIND_CASES) {
    expect({ wind, shows: windText(wind) }).toEqual({ wind, shows });
  }

  for (const [uv, shows] of FRAME_UV_CASES) {
    expect({ uv, shows: uvText(uv) }).toEqual({ uv, shows });
  }

  for (const { value, unit, shows } of FRAME_MEASURE_CASES) {
    expect({ value, shows: measureText(value, unit) }).toEqual({ value, shows });
  }
});

test("lays each day on the week's bar", () => {
  for (const { name, days, current, shows } of FRAME_WEEK_CASES) {
    const range = weekRange(days, current);

    expect({ name, range }).toEqual({ name, range: shows?.range });

    if (!range || !shows) continue;

    days.forEach((day, index) => {
      const [low = Number.NaN, high = Number.NaN] = shows.rows[index] ?? [];

      expect(weekShare(day.low ?? day.high, range)).toBeCloseTo(low, 6);
      expect(weekShare(day.high, range)).toBeCloseTo(high, 6);
    });

    if (current !== undefined) {
      expect(weekShare(current, range)).toBeCloseTo(shows.now ?? Number.NaN, 6);
    }
  }
});
