import { expect, test } from 'bun:test';

import { createHomeAssistantClient } from './client';
import type { EntityState } from './client';
import { createHomeWeather } from './weather';

const HOME = { url: 'http://homeassistant.local:8123', token: 'h'.repeat(40) };

const home = (states: () => EntityState[] | Response, config: typeof HOME | object = HOME) => {
  let reads = 0;

  const client = createHomeAssistantClient(async () => config, (async (
    _input: RequestInfo | URL,
  ) => {
    reads++;

    const answer = states();

    return answer instanceof Response ? answer : Response.json(answer);
  }) as typeof fetch);

  return { weather: createHomeWeather(client), reads: () => reads };
};

test("reads the first weather entity once, then keeps it until it's cleared", async () => {
  const { weather, reads } = home(() => [
    { entity_id: 'light.kitchen', state: 'on', attributes: {} },
    {
      entity_id: 'weather.forecast_home',
      state: 'partlycloudy',
      attributes: { temperature: 62.4, temperature_unit: '°F' },
    },
    {
      entity_id: 'weather.other',
      state: 'rainy',
      attributes: { temperature: 50, temperature_unit: '°F' },
    },
  ]);

  const reading = { temperature: 62.4, unit: '°F', condition: 'partlycloudy' };

  expect(await weather()).toEqual(reading);
  expect(await weather()).toEqual(reading);
  expect(reads()).toBe(1);
  weather.clear();
  expect(await weather()).toEqual(reading);
  expect(reads()).toBe(2);
});

test('says nothing without Home Assistant, a weather entity or a reading', async () => {
  const unconfigured = home(() => [], {});

  expect(await unconfigured.weather()).toBeNull();
  expect(unconfigured.reads()).toBe(0);

  expect(
    await home(() => [{ entity_id: 'light.kitchen', state: 'on', attributes: {} }]).weather(),
  ).toBeNull();
  expect(
    await home(() => [
      { entity_id: 'weather.home', state: 'unavailable', attributes: { restored: true } },
    ]).weather(),
  ).toBeNull();
});

test('a failed read is not kept, so the next one asks again', async () => {
  let down = true;

  const { weather, reads } = home(() =>
    down
      ? new Response('Down', { status: 502 })
      : [
          {
            entity_id: 'weather.home',
            state: 'sunny',
            attributes: { temperature: 70, temperature_unit: '°F' },
          },
        ],
  );

  await expect(weather()).rejects.toThrow();
  down = false;
  expect(await weather()).toEqual({ temperature: 70, unit: '°F', condition: 'sunny' });
  expect(reads()).toBe(2);
});
