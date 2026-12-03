import { afterEach, expect, test } from 'bun:test';

import { FrameForecastSchema } from '@visor/shared/frame/frame';
import { eventually } from '@visor/testing/eventually.fixture';

import { FAKE_TOKEN, startFakeHome } from '../fake-home.fixture';
import type { FakeHomeOptions } from '../fake-home.fixture';
import { createHomeAssistantLive } from '../live';
import { createFrameForecast } from './forecast';
import { createForecastLease } from './forecast-lease';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const HOUR = 3_600_000;
const NOW = Date.parse('2026-11-12T15:20:00Z');

const HOURLY = Array.from({ length: 30 }, (_, index) => ({
  datetime: new Date(NOW - 2 * HOUR + index * HOUR).toISOString(),
  temperature: 40 + index,
  condition: 'cloudy',
}));

const DAILY = Array.from({ length: 8 }, (_, index) => ({
  datetime: new Date(NOW + index * 24 * HOUR).toISOString(),
  temperature: 50 + index,
  templow: 30 + index,
  condition: 'sunny',
}));

const fixture = (configured = true, options: FakeHomeOptions = {}) => {
  const home = startFakeHome({
    states: { 'weather.home': { s: 'sunny', a: { temperature: 44, temperature_unit: '°F' } } },
    forecasts: { hourly: HOURLY, daily: DAILY },
    ...options,
  });

  const live = createHomeAssistantLive({
    config: async () => (configured ? { url: home.url, token: FAKE_TOKEN } : {}),
    idleMs: 30,
    backoff: { first: 20, max: 100 },
  });

  const forecast = createFrameForecast({ live, now: () => NOW, timeZone: () => 'UTC' });

  const lease = createForecastLease({
    forecast,
    configured: async () => configured,
    holdMs: 200,
  });

  cleanup.push(home.stop, live.close, forecast.close, lease.close);

  return { home, forecast, lease };
};

test('the first ask follows Home Assistant and answers with the hours and days', async () => {
  const { home, lease } = fixture();
  const answer = await lease.read();

  expect(FrameForecastSchema.safeParse(answer).success).toBe(true);
  expect(answer?.now?.temperature).toBe(44);
  expect(answer?.hourly.length).toBeGreaterThan(0);
  expect(answer?.daily.length).toBeGreaterThan(0);
  expect(home.forecastFollowers()).toBe(2);
});

test('asks keep it followed, and it lets go once they stop', async () => {
  const { home, lease } = fixture();

  await lease.read();

  for (let ask = 0; ask < 3; ask++) {
    await Bun.sleep(100);
    await lease.read();
    expect(home.forecastFollowers()).toBe(2);
  }

  expect(
    home.received.filter((message) => message.type === 'weather/subscribe_forecast'),
  ).toHaveLength(2);
  await eventually(() => home.forecastFollowers() === 0);
});

// Timed from the ask, which waits at most three seconds for the forecasts.
const timedRead = async (lease: ReturnType<typeof fixture>['lease']) => {
  const started = performance.now();
  const answer = await lease.read();

  return { answer, took: performance.now() - started };
};

test('a weather entity with days but no hours answers as soon as Home Assistant says so', async () => {
  const { lease } = fixture(true, { forecasts: { daily: DAILY } });
  const { answer, took } = await timedRead(lease);

  expect(answer?.hourly).toEqual([]);
  expect(answer?.daily.length).toBeGreaterThan(0);
  expect(took).toBeLessThan(1500);
});

test('a Home Assistant that refuses the hours still answers with the days at once', async () => {
  const { lease } = fixture(true, {
    noForecastSubscribe: true,
    commands: (message, send) => {
      const data = message.service_data;

      if (
        message.service !== 'get_forecasts' ||
        typeof data !== 'object' ||
        data === null ||
        !('type' in data) ||
        data.type !== 'hourly'
      ) {
        return false;
      }

      send({
        id: message.id,
        type: 'result',
        success: false,
        error: { code: 'service_validation_error', message: 'No hourly forecast.' },
      });

      return true;
    },
  });

  const { answer, took } = await timedRead(lease);

  expect(answer?.hourly).toEqual([]);
  expect(answer?.daily.length).toBeGreaterThan(0);
  expect(took).toBeLessThan(1500);
});

test('two first asks at once follow Home Assistant once', async () => {
  const { home, lease } = fixture();
  const [one, two] = await Promise.all([lease.read(), lease.read()]);

  expect(one?.daily.length).toBeGreaterThan(0);
  expect(two).toEqual(one);
  expect(
    home.received.filter((message) => message.type === 'weather/subscribe_forecast'),
  ).toHaveLength(2);
});

test('letting go leaves the forecast followed for whoever else follows it, like the frame', async () => {
  const { home, forecast, lease } = fixture();
  const frame = forecast.subscribe(() => {});

  cleanup.push(frame);
  await lease.read();
  await Bun.sleep(400);
  expect(home.forecastFollowers()).toBe(2);

  frame();
  await eventually(() => home.forecastFollowers() === 0);
});

test('without Home Assistant set up, it answers null and follows nothing', async () => {
  const { home, lease } = fixture(false);

  expect(await lease.read()).toBeNull();
  expect(home.connections()).toBe(0);
});
