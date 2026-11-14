import { afterEach, expect, test } from 'bun:test';

import { FrameVacuumUpkeepSchema } from '@visor/shared/frame-vacuum';
import { eventually } from '@visor/testing/eventually.fixture';

import { FAKE_TOKEN, type FakeHomeOptions, startFakeHome } from '../fake-home.fixture';
import { createHomeAssistantLive } from '../live';
import { createFrameHome } from './home';
import { cleansOf } from './vacuum-upkeep';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const VACUUM = 'vacuum.doretta';
const NOW = Date.parse('2026-11-13T20:00:00.000Z');
const HOUR = 3_600_000;
const seconds = (ms: number) => ms / 1000;

const row = (entityId: string, translationKey?: string, extra: Record<string, unknown> = {}) => ({
  entity_id: entityId,
  device_id: 'dev-doretta',
  has_entity_name: true,
  ...(translationKey ? { translation_key: translationKey } : {}),
  ...extra,
});

const state = (s: string, name: string, a: Record<string, unknown> = {}) => ({
  s,
  a: { friendly_name: `Doretta ${name}`, ...a },
});

// A Roborock like the owner's Doretta: its consumables, what's fitted, its errors, Do Not Disturb,
// its voice and its totals, all on its device, and a disabled sensor that stays out.
const HOME = {
  devices: [{ id: 'dev-doretta', name: 'Doretta' }],
  entities: [
    row(VACUUM),
    row('sensor.doretta_main_brush_time_left', 'main_brush_time_left'),
    row('sensor.doretta_side_brush_time_left', 'side_brush_time_left'),
    row('sensor.doretta_filter_time_left', 'filter_time_left'),
    row('sensor.doretta_sensor_time_left', 'sensor_time_left'),
    row('sensor.doretta_strainer_time_left', 'strainer_time_left', { disabled_by: 'integration' }),
    row('sensor.doretta_battery', 'battery'),
    row('sensor.doretta_vacuum_error', 'vacuum_error'),
    row('sensor.doretta_dock_error', 'dock_error'),
    row('sensor.doretta_total_cleaning_time', 'total_cleaning_time'),
    row('sensor.doretta_total_cleaning_area', 'total_cleaning_area'),
    row('sensor.doretta_total_cleaning_count', 'total_cleaning_count'),
    row('binary_sensor.doretta_mop_attached', 'mop_attached'),
    row('binary_sensor.doretta_water_shortage', 'water_shortage'),
    row('binary_sensor.doretta_charging', 'charging'),
    row('switch.doretta_do_not_disturb', 'dnd_switch'),
    row('time.doretta_do_not_disturb_begin', 'dnd_start_time'),
    row('time.doretta_do_not_disturb_end', 'dnd_end_time'),
    row('number.doretta_volume', 'volume'),
  ],
  states: {
    [VACUUM]: state('docked', 'Doretta'),
    'sensor.doretta_main_brush_time_left': state('212', 'Main brush time left', {
      unit_of_measurement: 'h',
    }),
    // Some integrations count in seconds, some only in percent.
    'sensor.doretta_side_brush_time_left': state(String(98 * 3600), 'Side brush time left', {
      unit_of_measurement: 's',
    }),
    'sensor.doretta_filter_time_left': state('43', 'Filter time left', {
      unit_of_measurement: '%',
    }),
    'sensor.doretta_sensor_time_left': state('3.9', 'Sensor time left', {
      unit_of_measurement: 'h',
    }),
    'sensor.doretta_strainer_time_left': state('10', 'Strainer', { unit_of_measurement: 'h' }),
    'sensor.doretta_battery': state('100', 'Battery', { unit_of_measurement: '%' }),
    'sensor.doretta_vacuum_error': state('none', 'Vacuum error'),
    'sensor.doretta_dock_error': state('water_empty', 'Dock error'),
    'sensor.doretta_total_cleaning_time': state('673200', 'Total cleaning time', {
      unit_of_measurement: 's',
    }),
    'sensor.doretta_total_cleaning_area': state('6240.4', 'Total cleaning area', {
      unit_of_measurement: 'm²',
    }),
    'sensor.doretta_total_cleaning_count': state('212', 'Total cleaning count'),
    'binary_sensor.doretta_mop_attached': state('on', 'Mop attached'),
    'binary_sensor.doretta_water_shortage': state('off', 'Water shortage', {
      device_class: 'problem',
    }),
    'binary_sensor.doretta_charging': state('on', 'Charging', { device_class: 'battery_charging' }),
    'switch.doretta_do_not_disturb': state('on', 'Do not disturb'),
    'time.doretta_do_not_disturb_begin': state('22:00:00', 'Do not disturb begin'),
    'time.doretta_do_not_disturb_end': state('08:00:00', 'Do not disturb end'),
    'number.doretta_volume': state('60', 'Volume', { min: 0, max: 100, step: 1 }),
  },
  // Its week: a clean today with a pause, and one on Tuesday cut short by an error.
  history: {
    [VACUUM]: [
      { s: 'docked', lu: seconds(NOW - 7 * 24 * HOUR) },
      { s: 'cleaning', lu: seconds(NOW - 80 * HOUR) },
      { s: 'error', lu: seconds(NOW - 80 * HOUR + 18 * 60_000) },
      { s: 'docked', lu: seconds(NOW - 79 * HOUR) },
      { s: 'cleaning', lu: seconds(NOW - 6 * HOUR) },
      { s: 'paused', lu: seconds(NOW - 6 * HOUR + 20 * 60_000) },
      { s: 'cleaning', lu: seconds(NOW - 6 * HOUR + 30 * 60_000) },
      { s: 'returning', lu: seconds(NOW - 6 * HOUR + 56 * 60_000) },
      { s: 'docked', lu: seconds(NOW - 5 * HOUR) },
    ],
  },
} satisfies FakeHomeOptions;

const fixture = async (options: FakeHomeOptions = HOME) => {
  const home = startFakeHome(options);

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    idleMs: 30,
  });

  const calls: { domain: string; service: string; data: Record<string, unknown> }[] = [];

  const frame = createFrameHome({
    live,
    client: {
      image: async () => new Uint8Array(),
      mediaArt: async () => ({ bytes: new Uint8Array(), type: 'image/jpeg' }),
      callService: async (domain, service, data) => {
        calls.push({ domain, service, data });

        return [];
      },
    },
    pinned: () => [VACUUM, 'light.kitchen'],
    now: () => NOW,
  });

  cleanup.push(home.stop, live.close, frame.close);
  cleanup.push(live.retain());
  await eventually(() => live.connected() && live.entities().has(VACUUM));

  return { frame, calls };
};

test("a vacuum's upkeep is what its device reports: parts, dock, errors, settings and history", async () => {
  const { frame } = await fixture();
  const upkeep = await frame.upkeep(VACUUM);

  expect(FrameVacuumUpkeepSchema.parse(upkeep)).toEqual(upkeep);
  expect(upkeep).toEqual({
    // Hours of a known life make a share of it; a percent sensor is its own.
    parts: [
      {
        id: 'sensor.doretta_main_brush_time_left',
        name: 'Main brush',
        kind: 'brush',
        hours: 212,
        percent: 71,
      },
      {
        id: 'sensor.doretta_side_brush_time_left',
        name: 'Side brush',
        kind: 'brush',
        hours: 98,
        percent: 49,
      },
      {
        id: 'sensor.doretta_filter_time_left',
        name: 'Filter',
        kind: 'filter',
        percent: 43,
      },
      {
        id: 'sensor.doretta_sensor_time_left',
        name: 'Sensor',
        kind: 'sensor',
        hours: 3.9,
        percent: 13,
      },
    ],
    // Charging isn't the dock's to say.
    dock: [
      { id: 'binary_sensor.doretta_mop_attached', name: 'Mop attached', on: true, problem: false },
      {
        id: 'binary_sensor.doretta_water_shortage',
        name: 'Water shortage',
        on: false,
        problem: true,
      },
    ],
    errors: ['Dock error: Water empty'],
    quiet: { id: 'switch.doretta_do_not_disturb', on: true, from: '22:00', to: '08:00' },
    volume: { id: 'number.doretta_volume', value: 60, min: 0, max: 100, step: 1 },
    totals: { cleans: 212, hours: 187, area: 6240, areaUnit: 'm²' },
    cleans: [
      { at: new Date(NOW - 6 * HOUR).toISOString(), minutes: 46 },
      { at: new Date(NOW - 80 * HOUR).toISOString(), minutes: 18 },
    ],
  });
});

test('a plain vacuum reports no upkeep, and a vacuum not pinned has none to read', async () => {
  const { frame } = await fixture({
    devices: [{ id: 'dev-doretta', name: 'Doretta' }],
    entities: [row(VACUUM)],
    states: { [VACUUM]: state('docked', 'Doretta') },
  });

  // Its history has no cleans in it, so even that list is left out.
  expect(await frame.upkeep(VACUUM)).toEqual({});
  expect(() => frame.upkeep('vacuum.other')).toThrow("That vacuum isn't pinned to the frame.");
  expect(() => frame.upkeep('light.kitchen')).toThrow("That vacuum isn't pinned to the frame.");
});

test("Do Not Disturb and the voice are set on the vacuum's own switch and number, in range", async () => {
  const { frame, calls } = await fixture();

  await frame.call({
    entity: VACUUM,
    service: 'turn_off',
    data: { part: 'switch.doretta_do_not_disturb' },
  });
  await frame.call({
    entity: VACUUM,
    service: 'set_value',
    data: { part: 'number.doretta_volume', value: 30 },
  });

  expect(calls).toEqual([
    { domain: 'switch', service: 'turn_off', data: { entity_id: 'switch.doretta_do_not_disturb' } },
    {
      domain: 'number',
      service: 'set_value',
      data: { entity_id: 'number.doretta_volume', value: 30 },
    },
  ]);

  // Another switch, another number, a value out of its range or a field it doesn't take is refused.
  for (const data of [
    { part: 'binary_sensor.doretta_mop_attached' },
    { part: 'switch.doretta_do_not_disturb', value: 1 },
  ])
    await expect(frame.call({ entity: VACUUM, service: 'turn_on', data })).rejects.toThrow();

  for (const data of [
    { part: 'number.doretta_volume', value: 101 },
    { part: 'sensor.doretta_battery', value: 10 },
    { part: 'number.doretta_volume' },
  ])
    await expect(frame.call({ entity: VACUUM, service: 'set_value', data })).rejects.toThrow();

  expect(calls).toHaveLength(2);
});

test('a clean still going counts to now, and one that never cleaned is no clean', () => {
  const at = (minutes: number) => NOW + minutes * 60_000;

  expect(
    cleansOf(
      [
        { state: 'returning', at: at(0) },
        { state: 'docked', at: at(5) },
        { state: 'cleaning', at: at(10) },
      ],
      at(25),
    ),
  ).toEqual([{ at: new Date(at(10)).toISOString(), minutes: 15 }]);
});
