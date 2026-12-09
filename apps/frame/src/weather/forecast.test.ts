import { expect, it } from 'bun:test';

import { fixtureWeather } from '../testing/sections.fixture';
import { dayText, nowFoot, readings, weekBars } from './forecast';

const now = new Date(2026, 10, 11, 7, 20).getTime();
const forecast = fixtureWeather(now);

it('lays the week on one bar, from its lowest low to its highest high', () => {
  const { rows, now: dot } = weekBars(forecast.daily, 48);

  expect(rows[0]?.left).toBeCloseTo(15.4, 1);
  expect(rows[0]?.width).toBeCloseTo(57.7, 1);
  expect(rows[6]?.left).toBe(0);
  expect(dot).toBeCloseTo(50, 1);
  expect(weekBars([{ date: '2026-11-11', high: 50, condition: 'sunny' }], undefined)).toEqual({
    rows: [{ left: 50, width: 1 }],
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
