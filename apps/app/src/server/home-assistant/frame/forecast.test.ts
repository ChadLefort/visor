import { afterEach, describe, expect, spyOn, test } from 'bun:test';

import { FrameStreamSchemas } from '@visor/frame-shared/wire/frame';
import { eventually } from '@visor/testing/eventually.fixture';

import { changeHeard, FAKE_TOKEN, startFakeHome } from '../fake-home.fixture';
import type { FakeHomeOptions } from '../fake-home.fixture';
import { createHomeAssistantLive } from '../live';
import { createFrameForecast } from './forecast';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ZONE = 'America/Chicago';
const NOW = Date.parse('2026-11-12T15:20:00Z');

const HOURLY = Array.from({ length: 30 }, (_, index) => ({
  datetime: new Date(Date.parse('2026-11-12T13:00:00Z') + index * HOUR).toISOString(),
  temperature: 40 + index,
  condition: index % 2 ? 'rainy' : 'cloudy',
  precipitation_probability: index * 3,
  wind_speed: 5 + index,
}));

const DAILY = Array.from({ length: 9 }, (_, index) => ({
  datetime: new Date(Date.parse('2026-11-11T06:00:00+00:00') + index * DAY).toISOString(),
  temperature: 50 + index,
  templow: 30 + index,
  condition: 'sunny',
  precipitation_probability: 10,
}));

const STATES: FakeHomeOptions['states'] = {
  'weather.home': {
    s: 'partlycloudy',
    a: {
      temperature: 44,
      temperature_unit: '°F',
      apparent_temperature: 39,
      humidity: 81,
      wind_speed: 12,
      wind_bearing: 225,
      wind_speed_unit: 'mph',
      uv_index: 2,
      dew_point: 38,
      pressure: 30.1,
      pressure_unit: 'inHg',
      visibility: 9,
      visibility_unit: 'mi',
      cloud_coverage: 60,
      attribution: 'Fake weather',
      supported_features: 3,
    },
  },
  'sun.sun': {
    s: 'above_horizon',
    a: { next_rising: '2026-11-13T12:42:00+00:00', next_setting: '2026-11-12T22:52:00+00:00' },
  },
  'light.porch': { s: 'off', a: {} },
};

const fixture = async (options: FakeHomeOptions = {}, { now = NOW, zone = ZONE } = {}) => {
  const home = startFakeHome({
    states: STATES,
    forecasts: { hourly: HOURLY, daily: DAILY },
    ...options,
  });

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    idleMs: 30,
    backoff: { first: 20, max: 100 },
  });

  const retain = spyOn(live, 'retain');
  const forecast = createFrameForecast({ live, now: () => now, timeZone: () => zone });

  cleanup.push(home.stop, live.close, forecast.close);

  return { home, live, retain, forecast };
};

const follow = (forecast: ReturnType<typeof createFrameForecast>) => {
  let heard = 0;
  const stop = forecast.subscribe(() => heard++);

  cleanup.push(stop);

  return { heard: () => heard, stop };
};

const asked = (home: ReturnType<typeof startFakeHome>, type: string) =>
  home.received.filter((message) => message.type === type);

describe('frame forecast', () => {
  test('maps the conditions, sun and forecasts, a day of hours and a week of days', async () => {
    const { forecast } = await fixture();

    follow(forecast);
    await eventually(() => forecast.snapshot().daily.length > 0);
    await eventually(() => forecast.snapshot().hourly.length > 0);

    const snapshot = forecast.snapshot();

    expect(FrameStreamSchemas.weather.safeParse(snapshot).success).toBe(true);
    expect(snapshot.now).toEqual({
      temperature: 44,
      unit: '°F',
      condition: 'partlycloudy',
      high: 51,
      low: 31,
      apparent: 39,
      humidity: 81,
      windSpeed: 12,
      windBearing: 225,
      windUnit: 'mph',
      uv: 2,
      dewPoint: 38,
      pressure: 30.1,
      pressureUnit: 'inHg',
      visibility: 9,
      visibilityUnit: 'mi',
      cloudCoverage: 60,
    });

    expect(snapshot.sunrise).toBe('2026-11-13T12:42:00.000Z');
    expect(snapshot.sunset).toBe('2026-11-12T22:52:00.000Z');

    expect(snapshot.hourly).toHaveLength(24);
    expect(snapshot.hourly[0]).toEqual({
      at: '2026-11-12T15:00:00.000Z',
      temperature: 42,
      condition: 'cloudy',
      precipitation: 6,
      windSpeed: 7,
    });

    expect(snapshot.hourly.at(-1)?.at).toBe('2026-11-13T14:00:00.000Z');

    expect(snapshot.daily.map((day) => day.date)).toEqual([
      '2026-11-12',
      '2026-11-13',
      '2026-11-14',
      '2026-11-15',
      '2026-11-16',
      '2026-11-17',
      '2026-11-18',
    ]);

    expect(snapshot.daily[0]).toEqual({
      date: '2026-11-12',
      high: 51,
      low: 31,
      condition: 'sunny',
      precipitation: 10,
    });
  });

  test('asks the forecast service when Home Assistant cannot follow forecasts', async () => {
    const { home, forecast } = await fixture({ noForecastSubscribe: true });

    follow(forecast);
    await eventually(() => forecast.snapshot().hourly.length === 24);
    await eventually(() => forecast.snapshot().daily.length === 7);

    const calls = asked(home, 'call_service');

    expect(asked(home, 'weather/subscribe_forecast')).toHaveLength(2);
    expect(
      calls
        .map((call) => call.service_data?.type)
        .toSorted((a, b) =>
          (typeof a === 'string' ? a : '').localeCompare(typeof b === 'string' ? b : ''),
        ),
    ).toEqual(['daily', 'hourly']);
    expect(calls[0]).toMatchObject({
      domain: 'weather',
      service: 'get_forecasts',
      target: { entity_id: 'weather.home' },
      return_response: true,
    });

    home.change('weather.home', 'rainy', { temperature: 43 });
    await eventually(() => asked(home, 'call_service').length === 4);
    expect(forecast.snapshot().now?.condition).toBe('rainy');
  });

  test('never asks for a forecast the weather entity does not have', async () => {
    const { home, forecast } = await fixture({
      noForecastSubscribe: true,
      states: { 'weather.home': { s: 'sunny', a: { supported_features: 1 } } },
    });

    follow(forecast);
    await forecast.answered();
    home.change('weather.home', 'rainy');
    await eventually(() => asked(home, 'call_service').length === 2);
    expect(asked(home, 'call_service').map((call) => call.service_data?.type)).toEqual([
      'daily',
      'daily',
    ]);
  });

  test('says nothing when what the frame would get is unchanged', async () => {
    const { home, live, forecast } = await fixture();
    const listener = follow(forecast);

    await eventually(() => forecast.snapshot().daily.length === 7);
    await eventually(() => forecast.snapshot().hourly.length === 24);

    const settled = changeHeard(live, 'light.porch');

    home.change('light.porch', 'on');
    await settled;

    const before = listener.heard();

    home.forecast('daily', DAILY);
    home.change('light.porch', 'off');
    home.change('weather.home', 'partlycloudy', { attribution: 'Other weather' });

    home.forecast(
      'daily',
      DAILY.map((day) => ({ ...day, precipitation_probability: 70 })),
    );
    await eventually(() => forecast.snapshot().daily[0]?.precipitation === 70);
    expect(listener.heard()).toBe(before + 1);
  });

  test('follows Home Assistant only while something subscribes', async () => {
    const { home, live, retain, forecast } = await fixture();

    expect(forecast.snapshot()).toEqual({ hourly: [], daily: [] });
    expect(retain).not.toHaveBeenCalled();
    expect(home.connections()).toBe(0);

    const listener = follow(forecast);

    expect(retain).toHaveBeenCalledTimes(1);
    await eventually(() => home.forecastFollowers() === 2);

    listener.stop();
    await eventually(() => home.forecastFollowers() === 0);
    expect(asked(home, 'unsubscribe_events')).toHaveLength(2);
    await eventually(() => home.open() === 0);
    expect(live.connected()).toBe(false);
  });

  test('follows forecasts again after Home Assistant comes back', async () => {
    const { home, forecast } = await fixture();

    follow(forecast);
    await eventually(() => home.forecastFollowers() === 2);
    home.drop();
    await eventually(() => home.connections() === 2 && home.forecastFollowers() === 2);
    expect(asked(home, 'weather/subscribe_forecast')).toHaveLength(4);
  });
});

describe('forecast mapping', () => {
  const shown = async (
    forecasts: FakeHomeOptions['forecasts'],
    clock?: { now: number; zone: string },
  ) => {
    const { forecast } = await fixture({ forecasts }, clock);

    follow(forecast);
    await eventually(() => forecast.snapshot().daily.length || forecast.snapshot().hourly.length);

    return forecast.snapshot();
  };

  test("a forecast's time falls on the owner's own date", async () => {
    const daily = [
      { datetime: '2026-11-13T03:00:00+00:00', temperature: 1, condition: 'sunny' },
      { datetime: '2026-11-14', temperature: 2, condition: 'sunny' },
      { datetime: 'soon', temperature: 3, condition: 'sunny' },
    ];

    const dates = async (zone: string) =>
      (await shown({ daily }, { now: NOW, zone })).daily.map((day) => day.date);

    expect(await dates('America/Chicago')).toEqual(['2026-11-12', '2026-11-14']);
    expect(await dates('Europe/Berlin')).toEqual(['2026-11-13', '2026-11-14']);
  });

  test('today is the owner’s today, even when it is tomorrow in UTC', async () => {
    const now = Date.parse('2026-11-13T04:30:00Z');

    const { daily } = await shown(
      {
        daily: [
          { datetime: '2026-11-11T06:00:00+00:00', temperature: 1, condition: 'sunny' },
          { datetime: '2026-11-12T06:00:00+00:00', temperature: 2, condition: 'sunny' },
          { datetime: '2026-11-13T06:00:00+00:00', temperature: 3, condition: 'sunny' },
        ],
      },
      { now, zone: 'America/Chicago' },
    );

    expect(daily.map((day) => [day.date, day.high])).toEqual([
      ['2026-11-12', 2],
      ['2026-11-13', 3],
    ]);
  });

  test('skips entries it cannot show and keeps one per hour, in order', async () => {
    const { hourly } = await shown({
      hourly: [
        { datetime: '2026-11-12T17:00:00Z', temperature: 3, condition: 'sunny' },
        { datetime: '2026-11-12T16:00:00Z', temperature: 2, condition: 'sunny' },
        { datetime: '2026-11-12T16:00:00Z', temperature: 9, condition: 'sunny' },
        { datetime: '2026-11-12T18:00:00Z', condition: 'sunny' },
        { datetime: 'later', temperature: 4, condition: 'sunny' },
        { datetime: '2026-11-12T19:00:00Z', temperature: 5 },
        { datetime: '2026-11-12T14:00:00Z', temperature: 1, condition: 'sunny' },
      ],
    });

    expect(hourly.map((hour) => hour.temperature)).toEqual([2, 3]);
  });
});
