import { afterEach, expect, test } from 'bun:test';

import { FrameForecastSchema } from '@visor/shared/frame';
import { eventually } from '@visor/testing/eventually.fixture';

import { FAKE_TOKEN, startFakeHome } from '../fake-home.fixture';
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

const fixture = (configured = true) => {
  const home = startFakeHome({
    states: { 'weather.home': { s: 'sunny', a: { temperature: 44, temperature_unit: '°F' } } },
    forecasts: { hourly: HOURLY, daily: DAILY },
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

  return { home, lease };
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

test('without Home Assistant set up, it answers null and follows nothing', async () => {
  const { home, lease } = fixture(false);

  expect(await lease.read()).toBeNull();
  expect(home.connections()).toBe(0);
});
