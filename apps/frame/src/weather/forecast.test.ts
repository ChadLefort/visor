import { expect, it } from 'bun:test';

import { fixtureWeather } from '../testing/sections.fixture';
import { dayText, nextHours, nowFoot, rainHint, readings, weekBars } from './forecast';

const now = new Date(2026, 10, 11, 7, 20).getTime();
const forecast = fixtureWeather(now);

it('takes the next 12 hours from the one under way', () => {
  const hours = nextHours(forecast.hourly, now);

  expect(hours).toHaveLength(12);
  expect(new Date(hours[0]?.at ?? '').getHours()).toBe(7);
  expect(nextHours(forecast.hourly, now + 15 * 3_600_000)).toHaveLength(9);
});

it('says when rain gets likely, from the first hour at half or more', () => {
  expect(rainHint(forecast.hourly, now)).toBe('Rain likely from 4 PM');
  expect(rainHint(forecast.hourly, now + 9 * 3_600_000)).toBe('Rain likely now');
  expect(
    rainHint(
      forecast.hourly.map((hour) => ({ ...hour, precipitation: 10 })),
      now,
    ),
  ).toBeUndefined();
  expect(rainHint([], now)).toBeUndefined();
});

it('names the wind on eight points and the UV index with its band', () => {
  const shown = (label: string, change: Partial<NonNullable<typeof forecast.now>>) =>
    readings(forecast.now && { ...forecast.now, ...change }).find(
      (reading) => reading.label === label,
    )?.value;

  const compass = (windBearing: number) => shown('Wind', { windBearing })?.split(' ').at(-1);
  const uvText = (uv: number) => shown('UV index', { uv });

  expect(compass(315)).toBe('NW');
  expect(compass(0)).toBe('N');
  expect(compass(359)).toBe('N');
  expect(compass(-90)).toBe('W');
  expect(compass(135)).toBe('SE');
  expect(compass(112)).toBe('E');
  expect(uvText(2)).toBe('2, low');
  expect(uvText(5.4)).toBe('5, moderate');
  expect(uvText(7)).toBe('7, high');
  expect(uvText(9)).toBe('9, very high');
  expect(uvText(11)).toBe('11, extreme');
});

it('lays the week on one bar, from its lowest low to its highest high', () => {
  const { rows, now: dot } = weekBars(forecast.daily, 48);

  expect(rows[0]?.left).toBeCloseTo(15.4, 1);
  expect(rows[0]?.width).toBeCloseTo(57.7, 1);
  expect(rows[6]?.left).toBe(0);
  expect(dot).toBeCloseTo(50, 1);
  expect(weekBars([{ date: '2026-11-11', high: 50, condition: 'sunny' }], undefined)).toEqual({
    rows: [{ left: 0, width: 1 }],
    now: undefined,
  });
});

it('reads what Home Assistant gives of the weather now, and leaves out what it does not', () => {
  expect(readings(forecast.now).map(({ label, value }) => `${label}: ${value}`)).toEqual([
    'Wind: 8 mph NW',
    'Humidity: 62%',
    'UV index: 2, low',
    'Dew point: 36°',
    'Pressure: 30.1 inHg',
    'Visibility: 10 mi',
    'Cloud cover: 45%',
  ]);
  expect(readings(undefined)).toEqual([]);
  expect(nowFoot(forecast)).toEqual(['Feels like 44°', 'H 54° · L 39°']);

  expect(nowFoot({ hourly: [], daily: forecast.daily })).toEqual(['H 54° · L 39°']);
});

it('calls the first day Today and the rest by weekday', () => {
  expect(dayText(forecast.daily[0] ?? { date: '', high: 0, condition: '' }, new Date(now))).toBe(
    'Today',
  );
  expect(dayText(forecast.daily[1] ?? { date: '', high: 0, condition: '' }, new Date(now))).toBe(
    'Thu',
  );
});

it('keeps a Celsius forecast in its own unit', () => {
  const celsius = fixtureWeather(now, '°C');

  expect(celsius.now?.temperature).toBe(9);
  expect(celsius.now?.windUnit).toBe('km/h');
  expect(weekBars(celsius.daily, celsius.now?.temperature).now).toBeGreaterThan(40);
});
