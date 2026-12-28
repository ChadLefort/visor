import { afterEach, expect, test } from 'bun:test';

import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';
import { eventually } from '@visor/testing/eventually.fixture';

import { FAKE_TOKEN, startFakeHome, startStalledHome } from './fake-home.fixture';
import type { FakeHomeOptions } from './fake-home.fixture';
import { createHomeAssistantLive } from './live';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const KITCHEN = {
  areas: [
    { area_id: 'kitchen', name: 'Kitchen' },
    { area_id: 'hall', name: 'Hall' },
  ],
  devices: [{ id: 'dev-ceiling', area_id: 'kitchen' }],
  entities: [
    { entity_id: 'light.ceiling', device_id: 'dev-ceiling', area_id: null },
    { entity_id: 'lock.front', area_id: 'hall', device_id: null },
  ],
  states: {
    'light.ceiling': { s: 'on', a: { friendly_name: 'Ceiling', brightness: 128 } },
    'lock.front': { s: 'locked', a: { friendly_name: 'Front door' } },
  },
} satisfies FakeHomeOptions;

const fixture = (options: FakeHomeOptions = KITCHEN, token = FAKE_TOKEN) => {
  const home = startFakeHome(options);

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token }),
    backoff: { first: 20, max: 100 },
    idleMs: 30,
    heartbeatMs: 50,
  });

  cleanup.push(home.stop, live.close);

  return { home, live };
};

test('follows every state with each area resolved through its device', async () => {
  const { home, live } = fixture();

  expect(home.connections()).toBe(0);

  const release = live.retain();

  await eventually(() => live.connected());
  expect(home.received.find((message) => message.type === 'auth')?.access_token).toBe(FAKE_TOKEN);
  expect(live.entities().get('light.ceiling')?.state).toBe('on');
  expect(live.area('light.ceiling')).toBe('kitchen');
  expect(live.area('lock.front')).toBe('hall');
  expect(live.areas().get('kitchen')).toBe('Kitchen');
  expect(live.temperatureUnit()).toBe('°F');

  home.change('light.ceiling', 'off', { brightness: null });
  await eventually(() => live.entities().get('light.ceiling')?.state === 'off');
  expect(live.entities().get('light.ceiling')?.attributes.friendly_name).toBe('Ceiling');
  release();
});

test('reconnects with backoff after Home Assistant goes away, keeping the last states', async () => {
  const { home, live } = fixture();
  const connections: boolean[] = [];

  live.onChange(({ connected }) => connections.push(connected));
  live.retain();
  await eventually(() => live.connected());

  home.drop();
  await eventually(() => connections.includes(false));
  expect(live.entities().get('lock.front')?.state).toBe('locked');

  await eventually(() => home.connections() === 2);
  await eventually(() => live.connected());
});

test('an entity removed while Visor was disconnected is gone after it reconnects', async () => {
  const { home, live } = fixture();
  const changed: string[] = [];

  live.retain();
  await eventually(() => live.connected());
  live.onChange(({ entities }) => changed.push(...entities));

  home.drop();
  home.push({ r: ['lock.front'] });
  await eventually(() => home.connections() === 2);
  await eventually(() => changed.includes('light.ceiling'));

  expect(live.connected()).toBe(true);
  expect([...live.entities().keys()]).toEqual(['light.ceiling']);
  expect(changed).toContain('lock.front');
});

test('a connection that stops answering pings is dropped and opened again', async () => {
  const { home, live } = fixture({ ...KITCHEN, silent: true });

  live.retain();
  await eventually(() => home.connections() >= 2, { timeout: 2000 });
});

const stalled = (admit: boolean) => {
  const home = startStalledHome({ admit });

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    backoff: { first: 20, max: 100 },
    heartbeatMs: 50,
    commandMs: 1000,
  });

  cleanup.push(home.stop, live.close);
  live.retain();

  return home;
};

test('a home that accepts the connection but never lets Visor in is tried again', async () => {
  const home = stalled(false);

  await eventually(() => home.connections() >= 3, { timeout: 3000 });
});

test("a dead link that never answers the closing handshake doesn't stop reconnecting", async () => {
  const home = stalled(true);

  await eventually(() => home.connections() >= 3, { timeout: 3000 });
});

test('connects only while retained, and lets go after the idle wait', async () => {
  const { home, live } = fixture();
  const release = live.retain();

  await eventually(() => home.open() === 1);
  release();
  await eventually(() => home.open() === 0);
  expect(live.connected()).toBe(false);
});

test('without a saved token nothing connects', async () => {
  const home = startFakeHome(KITCHEN);
  const live = createHomeAssistantLive({ config: async () => ({ url: home.url }) });

  cleanup.push(home.stop, live.close);
  live.retain();
  await live.ready(50);
  expect(home.connections()).toBe(0);
});

test('a rejected token is logged without the token, and retried slowly', async () => {
  const logging = getConfig();
  const records: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      { category: ['visor', 'home-assistant'], sinks: ['capture'], lowestLevel: 'debug' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });
  cleanup.push(async () => {
    if (logging) await configure({ ...logging, reset: true });
  });

  const wrong = 'w'.repeat(40);
  const { live } = fixture(KITCHEN, wrong);

  live.retain();
  await eventually(() => records.length > 0);
  expect(live.connected()).toBe(false);
  expect(
    JSON.stringify(records.map(({ message, properties }) => [message, properties])),
  ).not.toContain(wrong);
});

test('entity events add, change, drop attributes and remove', async () => {
  const { home, live } = fixture();
  const changes: ReadonlySet<string>[] = [];

  live.retain();
  await eventually(() => live.connected());
  live.onChange(({ entities }) => {
    if (entities.size) changes.push(entities);
  });

  home.push({ a: { 'light.a': { s: 'on', a: { brightness: 10, effect: 'x' }, lc: 1 } } });
  await eventually(() => changes.length === 1);
  home.push({
    c: {
      'light.a': { '+': { a: { brightness: 20 } }, '-': { a: ['effect'] } },
      'light.unknown': { '+': { s: 'on' } },
    },
  });
  await eventually(() => changes.length === 2);

  expect(changes[1]).toEqual(new Set(['light.a']));
  expect(live.entities().get('light.a')).toEqual({
    state: 'on',
    attributes: { brightness: 20 },
    changedAt: 1000,
  });

  home.push({ r: ['light.a'] });
  await eventually(() => changes.length === 3);
  expect(changes[2]).toEqual(new Set(['light.a']));
  expect(live.entities().has('light.a')).toBe(false);
});

test('an entity in an unknown area, or on a device Home Assistant does not list, has none', async () => {
  const { live } = fixture({
    areas: [{ area_id: 'kitchen', name: 'Kitchen' }],
    entities: [
      { entity_id: 'light.a', area_id: 'garage' },
      { entity_id: 'light.b', device_id: 'missing' },
    ],
    states: { 'light.a': { s: 'on', a: {} }, 'light.b': { s: 'on', a: {} } },
  });

  live.retain();
  await eventually(() => live.connected());
  expect(live.areas().get('kitchen')).toBe('Kitchen');
  expect(live.area('light.a')).toBeUndefined();
  expect(live.area('light.b')).toBeUndefined();
});
