import { afterEach, expect, test } from 'bun:test';

import type { FrameRing } from '@visor/shared/frame-camera';
import { eventually } from '@visor/testing/eventually.fixture';

import { changeHeard, FAKE_TOKEN, type FakeHomeOptions, startFakeHome } from '../fake-home.fixture';
import { createHomeAssistantLive } from '../live';
import { createCameraEvents } from './camera-events';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const NOW = Date.parse('2026-11-12T20:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
const OLD_RING = iso(NOW - 3_600_000);
const OLD_MOTION = iso(NOW - 600_000);

// The owner's Nest doorbell: a camera and its two event entities on one device, and a garage
// camera on another, with a chime of its own.
const HOME = {
  // The doorbell's device is in the porch; the garage camera is in the garage itself.
  areas: [
    { area_id: 'porch', name: 'Porch' },
    { area_id: 'garage', name: 'Garage' },
  ],
  devices: [{ id: 'nest', area_id: 'porch' }, { id: 'garage' }],
  entities: [
    { entity_id: 'camera.front_door_doorbell', device_id: 'nest' },
    { entity_id: 'event.front_door_doorbell_chime', device_id: 'nest' },
    { entity_id: 'event.front_door_doorbell_motion', device_id: 'nest' },
    { entity_id: 'camera.garage', device_id: 'garage', area_id: 'garage' },
    { entity_id: 'event.garage_chime', device_id: 'garage' },
  ],
  states: {
    'camera.front_door_doorbell': { s: 'streaming', a: { friendly_name: 'Front Door Doorbell' } },
    'event.front_door_doorbell_chime': {
      s: OLD_RING,
      a: { device_class: 'doorbell', event_types: ['doorbell_chime'] },
    },
    'event.front_door_doorbell_motion': {
      s: OLD_MOTION,
      a: { device_class: 'motion', event_types: ['camera_motion', 'camera_person'] },
    },
    'camera.garage': { s: 'idle', a: { friendly_name: 'Garage' } },
    'event.garage_chime': { s: OLD_RING, a: { device_class: 'doorbell' } },
  },
} satisfies FakeHomeOptions;

const CARDS = [
  { entity: 'camera.front_door_doorbell', ring: true },
  { entity: 'camera.garage', ring: false },
];

const fixture = (history: FakeHomeOptions['history'] = {}) => {
  const home = startFakeHome({ ...HOME, history });
  let now = NOW;

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    backoff: { first: 20, max: 100 },
    idleMs: 30,
    heartbeatMs: 1000,
  });

  const events = createCameraEvents({ live, cards: async () => CARDS, now: () => now });
  const rings: FrameRing[] = [];

  cleanup.push(home.stop, live.close, events.close);

  return {
    home,
    live,
    events,
    rings,
    listen: () => events.onRing((ring) => rings.push(ring)),
    ready: () => eventually(() => live.connected() && live.entities().size === 5),
    later: (ms: number) => {
      now += ms;
    },
  };
};

test('names each camera card with its area, last ring and motion, from its own device', async () => {
  const f = fixture();
  const stop = f.events.subscribe(() => {});

  await f.ready();
  expect(await f.events.snapshot()).toEqual([
    {
      id: 'camera.front_door_doorbell',
      name: 'Front Door Doorbell',
      // Its device's area, the camera having none of its own.
      area: 'porch',
      ring: OLD_RING,
      motion: OLD_MOTION,
    },
    { id: 'camera.garage', name: 'Garage', area: 'garage', ring: OLD_RING },
  ]);
  stop();
});

test('rings once for a fresh press, then not again for 30 seconds', async () => {
  const f = fixture();

  f.listen();
  await f.ready();
  // The chime's state already there when Visor connected is history, not a ring.
  expect(f.rings).toEqual([]);

  f.home.change('event.front_door_doorbell_chime', iso(NOW - 1000));
  await eventually(() => f.rings.length === 1);
  expect(f.rings).toEqual([{ camera: 'camera.front_door_doorbell', at: iso(NOW - 1000) }]);

  f.later(10_000);
  f.home.change('event.front_door_doorbell_chime', iso(NOW + 9000));
  f.later(25_000);
  f.home.change('event.front_door_doorbell_chime', iso(NOW + 34_000));
  await eventually(() => f.rings.length === 2);
  expect(f.rings[1]).toEqual({ camera: 'camera.front_door_doorbell', at: iso(NOW + 34_000) });
});

test("doesn't ring for a card that turned it off, an old press, or a reconnect", async () => {
  const f = fixture();

  f.listen();
  await f.ready();

  const late = changeHeard(f.live, 'event.front_door_doorbell_chime');

  f.home.change('event.garage_chime', iso(NOW - 1000));
  // Heard late, after Home Assistant was away a while.
  f.home.change('event.front_door_doorbell_chime', iso(NOW - 120_000));
  await late;

  // Home Assistant restarts and sends every state again.
  const connections = f.home.connections();

  f.home.drop();
  await eventually(() => f.home.connections() > connections);
  await f.ready();

  // A fresh press after all that rings, and is the only ring.
  const press = { camera: 'camera.front_door_doorbell', at: iso(NOW - 500) };

  f.home.change('event.front_door_doorbell_chime', press.at);
  await eventually(() => f.rings.length > 0);
  expect(f.rings).toEqual([press]);
});

test('says the cameras changed on motion, not on unrelated entities', async () => {
  const f = fixture();
  let heard = 0;

  f.events.subscribe(() => heard++);
  await f.ready();
  await f.events.snapshot();
  heard = 0;

  f.home.change('camera.garage', 'recording');
  await eventually(() => heard === 1);
  f.home.change('event.front_door_doorbell_motion', iso(NOW));
  await eventually(() => heard === 2);
  expect((await f.events.snapshot())[0]?.motion).toBe(iso(NOW));
});

test('quiets a doorbell for an hour, and says so in the cameras section', async () => {
  const f = fixture();

  f.listen();
  await f.ready();
  f.events.quiet('camera.front_door_doorbell', true);
  expect((await f.events.snapshot())[0]?.quiet).toBe(iso(NOW + 3_600_000));

  // The press is checked against the quiet hour as it's heard, before this resolves.
  const quieted = changeHeard(f.live, 'event.front_door_doorbell_chime');

  f.home.change('event.front_door_doorbell_chime', iso(NOW - 1000));
  await quieted;

  // Ended by hand, it rings again, and only for the press after; the garage, never quieted, says
  // nothing of it.
  const press = { camera: 'camera.front_door_doorbell', at: iso(NOW + 39_000) };

  f.events.quiet('camera.front_door_doorbell', false);
  f.later(40_000);
  f.home.change('event.front_door_doorbell_chime', press.at);
  await eventually(() => f.rings.length > 0);
  expect(f.rings).toEqual([press]);

  const [door, garage] = await f.events.snapshot();

  expect(door?.quiet).toBeUndefined();
  expect(garage?.quiet).toBeUndefined();
});

test('the quiet hour runs out by itself', async () => {
  const f = fixture();

  f.events.subscribe(() => {});
  await f.ready();
  f.events.quiet('camera.garage', true);
  f.later(3_600_001);
  expect((await f.events.snapshot())[1]?.quiet).toBeUndefined();
});

test("reads today's rings and motion from the event entities' history, newest first", async () => {
  const since = NOW - 8 * 3_600_000;

  const f = fixture({
    'event.front_door_doorbell_chime': [
      // Fired yesterday, so not today's; then twice today, the second written twice.
      { s: iso(since - 60_000), lu: (since - 60_000) / 1000 },
      { s: iso(NOW - 7_200_000), lu: (NOW - 7_200_000) / 1000 },
      { s: iso(NOW - 600_000), lu: (NOW - 600_000) / 1000 },
      { s: iso(NOW - 600_000), lu: (NOW - 590_000) / 1000 },
    ],
    'event.front_door_doorbell_motion': [
      { s: 'unknown', lu: since / 1000 },
      { s: iso(NOW - 300_000), lu: (NOW - 300_000) / 1000 },
    ],
  });

  f.events.subscribe(() => {});
  await f.ready();
  expect(await f.events.today('camera.front_door_doorbell', since)).toEqual({
    events: [
      { kind: 'motion', at: iso(NOW - 300_000) },
      { kind: 'ring', at: iso(NOW - 600_000) },
      { kind: 'ring', at: iso(NOW - 7_200_000) },
    ],
  });

  // A camera with no event entities has nothing today.
  expect(await f.events.today('camera.other', since)).toEqual({ events: [] });
});
