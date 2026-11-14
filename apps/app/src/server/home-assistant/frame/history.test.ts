import { afterEach, expect, test } from 'bun:test';

import { FRAME_HISTORY, FrameHistorySchema } from '@visor/shared/frame';
import { FRAME_SENSOR_RANGES, FrameSensorHistorySchema } from '@visor/shared/frame-devices';
import { eventually } from '@visor/testing/eventually.fixture';

import { FAKE_TOKEN, type FakeHomeOptions, startFakeHome } from '../fake-home.fixture';
import { createHomeAssistantLive } from '../live';
import { createFrameHistory, halfHourly, readSensorRange } from './history';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const NOW = Date.UTC(2026, 10, 12, 12, 0, 0);
const START = NOW / 1000 - 24 * 3600;
const HALF_HOUR = 1800;

// A reading every five minutes through the day, climbing one degree an hour.
const statistics = Array.from({ length: 288 }, (_, n) => ({
  start: (START + n * 300) * 1000,
  end: (START + (n + 1) * 300) * 1000,
  mean: 40 + Math.floor(n / 12),
}));

const HOME: FakeHomeOptions = {
  unit: '°F',
  states: {
    'sensor.outside': { s: '63', a: { unit_of_measurement: '°F', state_class: 'measurement' } },
    'sensor.power': { s: '120', a: { unit_of_measurement: 'W' } },
    'sensor.door_text': { s: 'open', a: {} },
    'climate.hall': { s: 'heat', a: { current_temperature: 68 } },
    'light.ceiling': { s: 'on', a: {} },
  },
  statistics: { 'sensor.outside': statistics },
  // No statistics for the power sensor, so its plain history is read instead.
  history: {
    'sensor.power': [
      { s: '100', lu: START - 600 },
      { s: '200', lu: START + 10 * HALF_HOUR + 60 },
      { s: 'unavailable', lu: START + 11 * HALF_HOUR },
    ],
    'climate.hall': [
      { s: 'heat', a: { current_temperature: 66 }, lu: START },
      { s: 'heat', a: { current_temperature: 70 }, lu: START + 40 * HALF_HOUR },
    ],
  },
};

const CARDS = [
  'sensor.outside',
  'sensor.power',
  'sensor.door_text',
  'climate.hall',
  'light.ceiling',
];

const fixture = async (cards = [...CARDS], refreshMs = 60_000) => {
  const home = startFakeHome(HOME);

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    idleMs: 30,
  });

  const history = createFrameHistory({ live, entities: () => cards, now: () => NOW, refreshMs });
  let heard = 0;

  cleanup.push(home.stop, live.close, history.close);
  cleanup.push(history.subscribe(() => heard++));
  await eventually(() => heard > 0);

  const asked = (type: string) => home.received.filter((message) => message.type === type);

  return { home, history, cards, heard: () => heard, asked };
};

test('half-hour means carry through quiet half hours and start at the first reading', () => {
  const points = halfHourly(
    [
      [START + 2 * HALF_HOUR + 10, 10],
      [START + 2 * HALF_HOUR + 20, 20],
      [START + 5 * HALF_HOUR, 30],
    ],
    START,
  );

  expect(points.slice(0, 4)).toEqual([
    [START + 2 * HALF_HOUR, 15],
    [START + 3 * HALF_HOUR, 15],
    [START + 4 * HALF_HOUR, 15],
    [START + 5 * HALF_HOUR, 30],
  ]);
  expect(points).toHaveLength(FRAME_HISTORY.points - 2);
  expect(halfHourly([], START)).toEqual([]);

  // The state the day began in counts toward the first half hour.
  expect(halfHourly([[START - 9000, 7]], START)[0]).toEqual([START, 7]);
});

test('numeric sensors and thermostats get a day of points, from statistics or history', async () => {
  const { history, asked } = await fixture();
  const day = history.snapshot();

  expect(FrameHistorySchema.safeParse(day).success).toBe(true);
  expect(Object.keys(day).sort()).toEqual(['climate.hall', 'sensor.outside', 'sensor.power']);

  const outside = day['sensor.outside'];

  expect(outside?.unit).toBe('°F');
  expect(outside?.points).toHaveLength(FRAME_HISTORY.points);
  expect(outside?.points[0]).toEqual([START, 40]);
  expect(outside?.points.at(-1)).toEqual([START + 47 * HALF_HOUR, 63]);

  const power = day['sensor.power']?.points ?? [];

  expect(day['sensor.power']?.unit).toBe('W');
  expect(power[0]).toEqual([START, 100]);
  expect(power[10]).toEqual([START + 10 * HALF_HOUR, 200]);
  // Unavailable isn't a reading, so the last one carries on.
  expect(power.at(-1)).toEqual([START + 47 * HALF_HOUR, 200]);

  expect(day['climate.hall']).toMatchObject({ unit: '°F' });
  expect(day['climate.hall']?.points[0]).toEqual([START, 66]);
  expect(day['climate.hall']?.points.at(-1)).toEqual([START + 47 * HALF_HOUR, 70]);

  const [stats] = asked('recorder/statistics_during_period');

  expect(stats).toMatchObject({
    statistic_ids: ['sensor.outside', 'sensor.power'],
    period: '5minute',
  });

  const histories = asked('history/history_during_period');

  expect(histories).toContainEqual(
    expect.objectContaining({
      entity_ids: ['sensor.power'],
      minimal_response: true,
      no_attributes: true,
    }),
  );
  expect(histories).toContainEqual(
    expect.objectContaining({ entity_ids: ['climate.hall'], minimal_response: false }),
  );
});

test('a refresh reads again only when the cards graph other entities, and resends only a change', async () => {
  const { history, cards, heard, asked } = await fixture(['sensor.outside']);

  expect(asked('recorder/statistics_during_period')).toHaveLength(1);
  history.refresh();

  // A read the first refresh started would run before this one, which reads both cards again.
  cards.push('climate.hall');
  history.refresh();
  await eventually(() => heard() === 2);
  expect(Object.keys(history.snapshot()).sort()).toEqual(['climate.hall', 'sensor.outside']);
  expect(asked('recorder/statistics_during_period')).toHaveLength(2);
});

test('the timed refresh asks Home Assistant again without resending an unchanged day', async () => {
  const { heard, asked } = await fixture(['sensor.outside'], 40);

  await eventually(() => asked('recorder/statistics_during_period').length >= 3);
  expect(heard()).toBe(1);
});

test("a sensor's 7 days are hourly statistics in two-hour points; without them, its history", async () => {
  const week = NOW / 1000 - 7 * 86_400;

  // One reading an hour all week, climbing a tenth of a degree each hour.
  const hourly = Array.from({ length: 168 }, (_, n) => ({
    start: (week + n * 3600) * 1000,
    mean: 60 + n / 10,
  }));

  const home = startFakeHome({
    ...HOME,
    statistics: { 'sensor.outside': hourly },
  });

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    idleMs: 30,
  });

  cleanup.push(home.stop, live.close, live.retain());
  await eventually(() => live.connected());

  const range = FrameSensorHistorySchema.parse(
    await readSensorRange(live, 'sensor.outside', '7', NOW),
  );

  expect(range.unit).toBe('°F');
  expect(range.points).toHaveLength(FRAME_SENSOR_RANGES[7].points);
  // Each two hours is the mean of its two hourly readings.
  expect(range.points[0]).toEqual([week, 60.05]);
  expect(range.points.at(-1)).toEqual([week + 83 * 7200, 76.65]);
  expect(
    home.received.find((message) => message.type === 'recorder/statistics_during_period')?.period,
  ).toBe('hour');

  // The power sensor keeps no statistics, so its 30 days come from its history.
  const power = await readSensorRange(live, 'sensor.power', '30', NOW);

  expect(power.unit).toBe('W');
  expect(power.points.at(-1)?.[1]).toBe(200);
  expect(power.points.length).toBeLessThanOrEqual(FRAME_SENSOR_RANGES[30].points);
});
