import { afterEach, expect, test } from 'bun:test';

import { VOICE_PE_RING_DEFAULT, type VoicePeRing } from '@visor/shared/integrations/home-assistant';
import { eventually } from '@visor/testing/eventually.fixture';

import { changeHeard, FAKE_TOKEN, type FakeState, startFakeHome } from './fake-home.fixture';
import { createHomeAssistantLive } from './live';
import { parseRegistry } from './registry';
import { createVoicePeSync, findVoicePeRings, voicePePalette } from './voice-pe';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const VOICE_PE = { manufacturer: 'Nabu Casa', model: 'Home Assistant Voice PE' };

const HOME = {
  devices: [
    { id: 'dev-kitchen-pe', ...VOICE_PE },
    { id: 'dev-office-pe', ...VOICE_PE },
    { id: 'dev-strip', manufacturer: 'Espressif', model: 'esp32-s3-devkitc-1' },
    // A Voice PE built in the ESPHome Device Builder, which has no project to name it.
    { id: 'dev-built-pe', manufacturer: 'Espressif', model: 'esp32-s3-devkitc-1' },
    { id: 'dev-box', manufacturer: 'Espressif', model: 'ESP32-S3-BOX' },
  ],
  entities: [
    {
      entity_id: 'light.kitchen_voice_led_ring',
      device_id: 'dev-kitchen-pe',
      platform: 'esphome',
      original_name: 'LED Ring',
    },
    // Renamed by the owner: still found by its original name.
    {
      entity_id: 'light.office_halo',
      device_id: 'dev-office-pe',
      platform: 'esphome',
      original_name: 'LED Ring',
    },
    // Another light on a Voice PE, and a ring-named light on another device.
    {
      entity_id: 'light.kitchen_voice_status',
      device_id: 'dev-kitchen-pe',
      platform: 'esphome',
      original_name: 'Status',
    },
    {
      entity_id: 'light.desk_led_ring',
      device_id: 'dev-strip',
      platform: 'esphome',
      original_name: 'LED Ring',
    },
    { entity_id: 'light.ceiling', platform: 'hue' },
    {
      entity_id: 'light.den_voice_led_ring',
      device_id: 'dev-built-pe',
      platform: 'esphome',
      original_name: 'LED Ring',
    },
    {
      entity_id: 'assist_satellite.den_voice',
      device_id: 'dev-built-pe',
      platform: 'esphome',
      original_name: 'Assist satellite',
    },
    // A satellite whose light isn't a ring.
    {
      entity_id: 'light.box_backlight',
      device_id: 'dev-box',
      platform: 'esphome',
      original_name: 'Backlight',
    },
    {
      entity_id: 'assist_satellite.box',
      device_id: 'dev-box',
      platform: 'esphome',
      original_name: 'Assist satellite',
    },
  ],
  states: {
    'light.kitchen_voice_led_ring': { s: 'off', a: {} },
    'light.office_halo': { s: 'off', a: {} },
    'light.kitchen_voice_status': { s: 'off', a: {} },
    'light.desk_led_ring': { s: 'off', a: {} },
    'light.ceiling': { s: 'on', a: {} },
    'light.den_voice_led_ring': { s: 'off', a: {} },
    'light.box_backlight': { s: 'off', a: {} },
  },
};

const ONE_DARK = { accent: '#4ec9b0', warning: '#dcdcaa', danger: '#ff8e87', info: '#569cd6' };
const LIGHT = { accent: '#7a33d7', warning: '#865511', danger: '#bd0e33', info: '#1a57d0' };

// Another action on the same device, which Visor leaves alone.
const ESPHOME_ACTIONS: Record<string, { description?: string }> = {
  kitchen_voice_set_visor_palette: {},
  kitchen_voice_other: {},
};

type Call = { domain: string; service: string; data: Record<string, unknown> };

type FixtureOptions = {
  ring?: VoicePeRing;
  firmware?: boolean;
  /** Rings whose calls Home Assistant refuses, like an unplugged Voice PE it hasn't noticed yet. */
  failing?: string[];
  states?: Record<string, FakeState>;
};

// Home Assistant reports color and brightness only while a light is on.
const lightState = (service: string, data: Record<string, unknown>): FakeState =>
  service === 'turn_on'
    ? {
        s: 'on',
        a: {
          rgb_color: data.rgb_color,
          brightness: Math.round((Number(data.brightness_pct) / 100) * 255),
        },
      }
    : { s: 'off', a: { rgb_color: null, brightness: null } };

const fixture = async ({
  ring = { ...VOICE_PE_RING_DEFAULT, enabled: true },
  firmware = false,
  failing = [],
  states = HOME.states,
}: FixtureOptions = {}) => {
  const home = startFakeHome({ ...HOME, states });

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    idleMs: 30,
    backoff: { first: 50, max: 50 },
  });

  const state = { ring, tokens: ONE_DARK as Record<string, string> };
  const themeListeners = new Set<() => void>();
  const calls: Call[] = [];
  // How often the sync planned a run and held the connection, and what it had sent each time its
  // runs went idle.
  const counts = { scheduled: 0, retained: 0 };
  const idles: Call[][] = [];

  const open = () =>
    createVoicePeSync({
      live: {
        ...live,
        retain: () => {
          counts.retained++;

          return live.retain();
        },
      },
      client: {
        // Each call changes the light as Home Assistant would, so the sync hears its own changes.
        callService: async (domain, service, data) => {
          calls.push({ domain, service, data });

          const id = String(data.entity_id);

          if (failing.includes(id)) throw new Error('Home Assistant answered 500');

          if (domain === 'light') home.push({ a: { [id]: lightState(service, data) } });

          return [];
        },
        services: async () => [
          { domain: 'light', services: { turn_on: {}, turn_off: {} } },
          { domain: 'esphome', services: firmware ? ESPHOME_ACTIONS : {} },
        ],
      },
      ring: async () => state.ring,
      tokens: async () => state.tokens,
      watchTheme: (changed) => {
        themeListeners.add(changed);

        return () => themeListeners.delete(changed);
      },
      debounceMs: 10,
      retry: { first: 300, max: 300 },
      schedule: (run, ms) => {
        counts.scheduled++;

        const timer = setTimeout(run, ms);

        return () => clearTimeout(timer);
      },
      onIdle: () => idles.push([...calls]),
    });

  const sync = open();

  cleanup.push(home.stop, live.close, sync.close);

  const changeTheme = (tokens: Record<string, string>) => {
    state.tokens = tokens;

    for (const listener of themeListeners) listener();
  };

  /** What had been sent the first time the syncs went idle with `check` true of it. */
  const idleWhen = (check: (sent: Call[]) => boolean) =>
    eventually(() => idles.find(check), { message: 'The syncs never went idle like that.' });

  /**
   * What had been sent once the syncs `cause` starts finish with none left to run. A sync only goes
   * idle with nothing waiting, so whatever an earlier one meant to send has been sent: the
   * sentinel before checking what wasn't.
   */
  const syncAfter = async (cause: () => unknown) => {
    const before = idles.length;

    await cause();

    return eventually(() => idles[before], { message: 'No sync ran.' });
  };

  let probes = 0;

  /** Resolves once Visor has heard everything Home Assistant sent before, like a ring's own changes. */
  const heardAll = async () => {
    const heard = changeHeard(live, 'light.ceiling');

    home.change('light.ceiling', 'on', { probe: ++probes });
    await heard;
  };

  return { home, sync, calls, state, counts, changeTheme, idleWhen, syncAfter, heardAll };
};

const callsTo = (calls: Call[], id: string) => calls.filter(({ data }) => data.entity_id === id);

const turnOn = (entity_id: string, rgb_color: number[], brightness_pct = 66) => ({
  domain: 'light',
  service: 'turn_on',
  data: { entity_id, rgb_color, brightness_pct },
});

const turnOff = (entity_id: string) => ({
  domain: 'light',
  service: 'turn_off',
  data: { entity_id },
});

const RINGS = ['light.den_voice_led_ring', 'light.kitchen_voice_led_ring', 'light.office_halo'];

const TEAL: [number, number, number] = [78, 201, 176];

const PURPLE: [number, number, number] = [122, 51, 215];

const themedOff = (id: string, color = TEAL) => [turnOn(id, color), turnOff(id)];

test('only LED Ring lights on Voice PEs and ESPHome voice satellites count as rings', () => {
  expect(findVoicePeRings(parseRegistry(HOME.entities, HOME.devices))).toEqual(RINGS);
  expect(
    findVoicePeRings(
      parseRegistry(
        HOME.entities.map((entity) => ({ ...entity, disabled_by: 'user' })),
        HOME.devices,
      ),
    ),
  ).toEqual([]);
});

test('an ESPHome LED strip named LED Ring is never a ring, wherever it is', () => {
  const strip = {
    entity_id: 'light.porch_led_ring',
    device_id: 'dev-porch',
    platform: 'esphome',
    original_name: 'LED Ring',
  };

  expect(
    findVoicePeRings(
      parseRegistry([strip], [{ id: 'dev-porch', manufacturer: 'Espressif', model: 'esp32dev' }]),
    ),
  ).toEqual([]);
  // A satellite on another device, or one from another integration, doesn't make it one.
  expect(
    findVoicePeRings(
      parseRegistry(
        [
          strip,
          { entity_id: 'assist_satellite.hall', device_id: 'dev-other', platform: 'esphome' },
          { entity_id: 'assist_satellite.porch', device_id: 'dev-porch', platform: 'wyoming' },
        ],
        [{ id: 'dev-porch' }, { id: 'dev-other' }],
      ),
    ),
  ).toEqual([]);
});

test('a theme color that is not plain hex leaves the rings alone', () => {
  expect(voicePePalette({ ...ONE_DARK, danger: 'rgba(255, 0, 0, 0.5)' })).toBeUndefined();
  expect(voicePePalette(ONE_DARK)?.accent).toEqual(TEAL);
});

test('when Home Assistant connects, each ring takes the accent, then turns off for idle', async () => {
  const { sync, calls, changeTheme, syncAfter, heardAll } = await fixture();

  await sync.refresh();
  await eventually(() => calls.length === 6);
  await heardAll();

  // The rings' own on and off sent nothing more, and neither does a sync the theme asks for.
  expect(await syncAfter(() => changeTheme(ONE_DARK))).toEqual(
    RINGS.flatMap((id) => themedOff(id)),
  );
});

test('a theme change recolors the rings once', async () => {
  const { sync, calls, changeTheme, syncAfter, heardAll } = await fixture();

  await sync.refresh();
  await eventually(() => calls.length === 6);
  await heardAll();
  calls.length = 0;

  changeTheme(LIGHT);
  changeTheme(LIGHT);
  await eventually(() => calls.length === 6);
  await heardAll();

  // A saved appearance that didn't change the colors sends nothing more.
  expect(await syncAfter(() => changeTheme(LIGHT))).toEqual(
    RINGS.flatMap((id) => themedOff(id, PURPLE)),
  );
});

test('the idle glow leaves the rings on, and a ring already glowing is left alone', async () => {
  const glowing = {
    s: 'on',
    a: { rgb_color: TEAL, brightness: Math.round(0.2 * 255) },
  };

  const { sync, calls, changeTheme, syncAfter, heardAll } = await fixture({
    ring: { enabled: true, idle: 'glow', brightness: 20 },
    states: { ...HOME.states, 'light.office_halo': glowing },
  });

  await sync.refresh();
  await eventually(() => calls.length === 2);
  await heardAll();

  expect(await syncAfter(() => changeTheme(ONE_DARK))).toEqual([
    turnOn('light.den_voice_led_ring', TEAL, 20),
    turnOn('light.kitchen_voice_led_ring', TEAL, 20),
  ]);
});

test("Visor's firmware also gets the whole palette through its action", async () => {
  const { sync, calls } = await fixture({ firmware: true });

  await sync.refresh();

  await eventually(() => calls.length === 7);
  expect(calls[0]).toEqual({
    domain: 'esphome',
    service: 'kitchen_voice_set_visor_palette',
    data: {
      accent: TEAL,
      warning: [220, 220, 170],
      danger: [255, 142, 135],
      info: [86, 156, 214],
    },
  });
});

test('a ring Home Assistant refuses holds no other ring back and is retried slowly', async () => {
  const { sync, idleWhen } = await fixture({ firmware: true, failing: ['light.office_halo'] });

  await sync.refresh();

  // The others were themed once, and their own on and off started no other sync.
  const first = await idleWhen((sent) => callsTo(sent, 'light.office_halo').length === 1);

  expect(callsTo(first, 'light.kitchen_voice_led_ring')).toEqual(
    themedOff('light.kitchen_voice_led_ring'),
  );
  expect(first.filter(({ domain }) => domain === 'esphome')).toHaveLength(1);
  expect(callsTo(first, 'light.office_halo')).toHaveLength(1);

  // After the wait only the failed ring is tried again.
  const retried = await idleWhen((sent) => callsTo(sent, 'light.office_halo').length === 2);

  expect(retried).toHaveLength(1 + 2 + 2 + 1 + 1);
});

test('after Home Assistant restarts, rings already themed are not flashed again', async () => {
  const { home, sync, calls, changeTheme, syncAfter, heardAll } = await fixture();

  await sync.refresh();
  await eventually(() => calls.length === 6);
  await heardAll();

  const connections = home.connections();

  calls.length = 0;
  home.drop();
  await eventually(() => home.connections() > connections && home.open() > 0);
  await heardAll();

  expect(await syncAfter(() => changeTheme(ONE_DARK))).toEqual([]);
});

test('a Voice PE that restarts is themed again when it comes back', async () => {
  const { home, sync, calls, changeTheme, syncAfter, heardAll } = await fixture();

  await sync.refresh();
  await eventually(() => calls.length === 6);
  await heardAll();
  calls.length = 0;

  expect(await syncAfter(() => home.change('light.office_halo', 'unavailable'))).toEqual([]);

  home.change('light.office_halo', 'off');
  await eventually(() => calls.length === 2);
  await heardAll();
  expect(await syncAfter(() => changeTheme(ONE_DARK))).toEqual(themedOff('light.office_halo'));
});

test('nothing is called and Home Assistant is not reached while it is off', async () => {
  const { home, sync, calls, counts, changeTheme, state, idleWhen } = await fixture({
    ring: VOICE_PE_RING_DEFAULT,
  });

  // Off, a theme change plans no sync and nothing holds the connection, so nothing can follow.
  await sync.refresh();
  changeTheme(LIGHT);
  expect(counts).toEqual({ scheduled: 0, retained: 0 });
  expect(home.connections()).toBe(0);

  // Turned on, then off again: it lets go of the connection and stops answering theme changes.
  state.ring = { ...VOICE_PE_RING_DEFAULT, enabled: true };
  await sync.refresh();
  await idleWhen((sent) => sent.length === 6);

  state.ring = VOICE_PE_RING_DEFAULT;
  await sync.refresh();
  await eventually(() => home.open() === 0, { message: 'It held on to Home Assistant.' });

  const { scheduled } = counts;

  calls.length = 0;
  changeTheme(ONE_DARK);
  expect(counts.scheduled).toBe(scheduled);
  expect(calls).toEqual([]);
});
