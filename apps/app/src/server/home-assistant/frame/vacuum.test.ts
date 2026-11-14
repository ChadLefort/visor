import { afterEach, expect, test } from 'bun:test';

import { FrameHomeSchema } from '@visor/shared/frame';
import { eventually } from '@visor/testing/eventually.fixture';

import { FAKE_TOKEN, startFakeHome } from '../fake-home.fixture';
import { createHomeAssistantLive } from '../live';
import { encodePng } from '../png.fixture';
import { createFrameHome } from './home';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

// A Roborock like the owner's: routines as buttons, mop settings as selects, its battery on its own
// sensor, and its rooms mapped to Home Assistant's areas.
const VACUUM = 'vacuum.robot';

const HOME = {
  areas: [
    { area_id: 'kitchen', name: 'Kitchen' },
    { area_id: 'living_room', name: 'Living Room' },
    { area_id: 'pantry', name: 'Pantry' },
  ],
  devices: [
    { id: 'dev-robot', area_id: 'pantry', name: 'Robot', identifiers: [['roborock', 'abc']] },
    // Roborock's custom map integration draws the map from a device of its own, the same robot.
    { id: 'dev-map', name: 'Robot', identifiers: [['roborock', 'abc']] },
  ],
  entities: [
    {
      entity_id: VACUUM,
      device_id: 'dev-robot',
      platform: 'roborock',
      options: {
        vacuum: { area_mapping: { living_room: ['0_13'], kitchen: ['0_12'], gone: ['0_99'] } },
      },
    },
    { entity_id: 'button.robot_after_meals', device_id: 'dev-robot', entity_category: null },
    {
      entity_id: 'button.robot_reset_filter',
      device_id: 'dev-robot',
      entity_category: 'config',
    },
    {
      entity_id: 'button.robot_reset_brush',
      device_id: 'dev-robot',
      entity_category: 'config',
      disabled_by: 'integration',
    },
    { entity_id: 'select.robot_mop_mode', device_id: 'dev-robot', entity_category: 'config' },
    { entity_id: 'select.robot_map', device_id: 'dev-robot', entity_category: 'config' },
    { entity_id: 'sensor.robot_battery', device_id: 'dev-robot', entity_category: 'diagnostic' },
    { entity_id: 'image.robot_map', device_id: 'dev-map', entity_category: 'diagnostic' },
    // An old map the owner hid, on the robot's own device: never the one drawn.
    { entity_id: 'image.robot_old_map', device_id: 'dev-robot', hidden_by: 'user' },
  ],
  states: {
    [VACUUM]: {
      s: 'docked',
      a: {
        friendly_name: 'Robot',
        fan_speed: 'balanced',
        fan_speed_list: ['quiet', 'balanced', 'turbo'],
      },
    },
    'button.robot_after_meals': {
      s: 'unknown',
      a: { friendly_name: 'Robot After Meals', icon: 'mdi:silverware-fork-knife' },
    },
    'button.robot_reset_filter': { s: 'unknown', a: { friendly_name: 'Robot Reset filter' } },
    'select.robot_mop_mode': {
      s: 'standard',
      a: { friendly_name: 'Robot Mop mode', options: ['standard', 'deep', 'fast'] },
    },
    'select.robot_map': { s: 'Home', a: { friendly_name: 'Robot Map', options: ['Home'] } },
    // A 10 millimetres a pixel map: the kitchen left and the living room right.
    'image.robot_map': {
      s: '2026-11-13T03:43:34+00:00',
      a: {
        friendly_name: 'Robot Home',
        calibration_points: [
          { vacuum: { x: 0, y: 0 }, map: { x: 0, y: 0 } },
          { vacuum: { x: 1000, y: 0 }, map: { x: 10, y: 0 } },
          { vacuum: { x: 0, y: 1000 }, map: { x: 0, y: 10 } },
        ],
        rooms: {
          '12': { number: 12, name: 'Kitchen', x0: 0, y0: 0, x1: 500, y1: 1000 },
          '13': { number: 13, name: 'Living Room', x0: 500, y0: 0, x1: 1000, y1: 1000 },
        },
      },
    },
    'image.robot_old_map': {
      s: '2026-01-01T00:00:00+00:00',
      a: {
        friendly_name: 'Robot Old map',
        calibration_points: [
          { vacuum: { x: 0, y: 0 }, map: { x: 0, y: 0 } },
          { vacuum: { x: 1000, y: 0 }, map: { x: 10, y: 0 } },
          { vacuum: { x: 0, y: 1000 }, map: { x: 0, y: 10 } },
        ],
      },
    },
    'sensor.robot_battery': {
      s: '87',
      a: { friendly_name: 'Robot Battery', device_class: 'battery', unit_of_measurement: '%' },
    },
  },
};

const fixture = async (platform = 'roborock') => {
  const home = startFakeHome({
    ...HOME,
    entities: HOME.entities.map((row) => (row.entity_id === VACUUM ? { ...row, platform } : row)),
  });

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    idleMs: 30,
  });

  const calls: { domain: string; service: string; data: Record<string, unknown> }[] = [];

  const frame = createFrameHome({
    live,
    client: {
      mediaArt: async () => ({ bytes: new Uint8Array(), type: 'image/jpeg' }),
      // The map: room 12's color left, room 13's right, the path over the kitchen and the robot in
      // the living room, both drawn over the floor.
      image: async () =>
        encodePng(10, 10, (x, y) => {
          if (x === 2 && y === 4) return [147, 194, 238, 255];

          if (x === 7 && y === 5) return [255, 255, 255, 255];

          return x < 5 ? [133, 193, 233, 255] : [245, 176, 65, 255];
        }),
      callService: async (domain, service, data) => {
        calls.push({ domain, service, data });

        return [];
      },
    },
    pinned: () => [VACUUM],
  });

  cleanup.push(home.stop, live.close, frame.close);
  cleanup.push(live.retain());
  await eventually(() => live.connected() && live.entities().has(VACUUM));

  return { home, frame, calls };
};

test("a vacuum's card has its battery, suction, mapped rooms, routines and choices", async () => {
  const { frame } = await fixture();
  const snapshot = frame.snapshot();

  expect(FrameHomeSchema.parse(snapshot)).toEqual(snapshot);
  expect(snapshot.entities).toEqual([
    {
      id: VACUUM,
      kind: 'vacuum',
      name: 'Robot',
      area: 'pantry',
      state: 'docked',
      sensitive: false,
      battery: 87,
      mapVersion: '2026-11-13T03:43:34+00:00',
      fanSpeed: 'balanced',
      fanSpeeds: ['quiet', 'balanced', 'turbo'],
      // Only areas that still exist, by name; the reset buttons and the one-map select stay out.
      rooms: [
        { id: 'kitchen', name: 'Kitchen' },
        { id: 'living_room', name: 'Living Room' },
      ],
      routines: [{ id: 'button.robot_after_meals', name: 'After Meals', icon: 'utensils' }],
      choices: [
        {
          id: 'select.robot_mop_mode',
          name: 'Mop mode',
          option: 'standard',
          options: ['standard', 'deep', 'fast'],
        },
      ],
    },
  ]);
});

test('a change to a part of a pinned vacuum reaches the frame', async () => {
  const { home, frame } = await fixture();
  let heard = 0;

  cleanup.push(frame.subscribe(() => heard++));
  home.change('sensor.robot_battery', '64', { device_class: 'battery' });

  await eventually(() => heard > 0);
  expect(frame.snapshot().entities[0]?.battery).toBe(64);
});

test('a vacuum cleans the rooms, presses the routines and sets the choices its card shows', async () => {
  const { frame, calls } = await fixture();

  await frame.call({ entity: VACUUM, service: 'clean_area', data: { areas: ['kitchen'] } });
  await frame.call({ entity: VACUUM, service: 'set_fan_speed', data: { mode: 'turbo' } });
  await frame.call({
    entity: VACUUM,
    service: 'press',
    data: { part: 'button.robot_after_meals' },
  });
  await frame.call({
    entity: VACUUM,
    service: 'select_option',
    data: { part: 'select.robot_mop_mode', mode: 'deep' },
  });
  await frame.call({ entity: VACUUM, service: 'return_to_base' });

  expect(calls).toEqual([
    {
      domain: 'vacuum',
      service: 'clean_area',
      data: { entity_id: VACUUM, cleaning_area_id: ['kitchen'] },
    },
    { domain: 'vacuum', service: 'set_fan_speed', data: { entity_id: VACUUM, fan_speed: 'turbo' } },
    { domain: 'button', service: 'press', data: { entity_id: 'button.robot_after_meals' } },
    {
      domain: 'select',
      service: 'select_option',
      data: { entity_id: 'select.robot_mop_mode', option: 'deep' },
    },
    { domain: 'vacuum', service: 'return_to_base', data: { entity_id: VACUUM } },
  ]);
});

test("a frame can't reach past what the vacuum's card shows", async () => {
  const { frame, calls } = await fixture();

  const refused = [
    // A config button, an area it doesn't map and an option the select doesn't offer.
    { entity: VACUUM, service: 'press' as const, data: { part: 'button.robot_reset_filter' } },
    { entity: VACUUM, service: 'clean_area' as const, data: { areas: ['pantry'] } },
    {
      entity: VACUUM,
      service: 'select_option' as const,
      data: { part: 'select.robot_mop_mode', mode: 'flood' },
    },
    { entity: VACUUM, service: 'set_fan_speed' as const, data: { mode: 'max' } },
    { entity: VACUUM, service: 'unlock' as const },
    { entity: VACUUM, service: 'start' as const, data: { part: 'button.robot_after_meals' } },
  ];

  for (const call of refused) await expect(frame.call(call)).rejects.toThrow();

  expect(calls).toEqual([]);
});

test("a vacuum's map draws its rooms, the areas they clean and where the robot is", async () => {
  const { frame } = await fixture();
  const map = await frame.map(VACUUM);

  expect(map).toEqual({
    version: '2026-11-13T03:43:34+00:00',
    width: 10,
    height: 10,
    // The path and the robot drawn over the floor take the room they're in.
    rows: Array.from({ length: 10 }, () => '5a5b'),
    rooms: [
      { letter: 'a', name: 'Kitchen', area: 'kitchen', x: 2, y: 4 },
      { letter: 'b', name: 'Living Room', area: 'living_room', x: 7, y: 4 },
    ],
    robot: { x: 7, y: 5 },
    zones: true,
  });
  await expect(frame.map('vacuum.not_pinned')).rejects.toThrow("isn't pinned");
});

test('a Roborock cleans an area drawn on its map, in its own millimetres', async () => {
  const { frame, calls } = await fixture();

  // Drawn from the bottom right, a cell is 100 millimetres either way.
  await frame.call({ entity: VACUUM, service: 'clean_zone', data: { zone: [4, 6, 1, 2.5] } });

  expect(calls).toEqual([
    {
      domain: 'roborock',
      service: 'set_vacuum_zoned_cleaning',
      data: { entity_id: VACUUM, x1: 100, y1: 250, x2: 400, y2: 600, repeats: 0 },
    },
  ]);

  // Past the map's edge, or with anything beside the zone.
  const refused = [
    { zone: [0, 0, 11, 4] as const },
    { zone: [0, 0, 4, 4] as const, areas: ['kitchen'] },
  ];

  for (const data of refused)
    await expect(
      frame.call({
        entity: VACUUM,
        service: 'clean_zone',
        data: { ...data, zone: [...data.zone] },
      }),
    ).rejects.toThrow();

  expect(calls).toHaveLength(1);
});

test("a vacuum whose integration can't clean a drawn area doesn't offer it", async () => {
  const { frame, calls } = await fixture('other');

  expect((await frame.map(VACUUM)).zones).toBeUndefined();
  await expect(
    frame.call({ entity: VACUUM, service: 'clean_zone', data: { zone: [0, 0, 4, 4] } }),
  ).rejects.toThrow("can't clean a drawn area");
  expect(calls).toEqual([]);
});
