import { afterEach, expect, test } from 'bun:test';

import { VOICE_PE_RING_DEFAULT } from '@visor/shared/integrations/home-assistant';
import type { VoicePeRing } from '@visor/shared/integrations/home-assistant';
import { eventually } from '@visor/testing/eventually.fixture';

import { changeHeard, FAKE_TOKEN, startFakeHome } from './fake-home.fixture';
import type { FakeState } from './fake-home.fixture';
import { createHomeAssistantLive } from './live';
import { createVoicePeSync } from './voice-pe';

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
    {
      entity_id: 'light.office_halo',
      device_id: 'dev-office-pe',
      platform: 'esphome',
      original_name: 'LED Ring',
    },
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

const ESPHOME_ACTIONS: Record<string, { description?: string }> = {
  kitchen_voice_set_visor_palette: {},
  kitchen_voice_other: {},
};

type Call = { domain: string; service: string; data: Record<string, unknown> };

type FixtureOptions = {
  ring?: VoicePeRing;
  firmware?: boolean;
  failing?: string[];
  states?: Record<string, FakeState>;
  entities?: Record<string, unknown>[];
  devices?: Record<string, unknown>[];
  tokens?: Record<string, string>;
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
  entities = HOME.entities,
  devices = HOME.devices,
  tokens = ONE_DARK,
}: FixtureOptions = {}) => {
  const home = startFakeHome({ entities, devices, states });

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    idleMs: 30,
    backoff: { first: 50, max: 50 },
  });

  const state = { ring, tokens };
  const themeListeners = new Set<() => void>();
  const calls: Call[] = [];
  const counts = { retained: 0, tokens: 0 };
  const starts: Call[][] = [];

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
        callService: async (domain, service, data) => {
          calls.push({ domain, service, data });

          const id = String(data.entity_id);

          if (failing.includes(id)) throw new Error('Home Assistant answered 500');

          if (domain === 'light') home.push({ a: { [id]: lightState(service, data) } });

          return [];
        },
        services: async () => {
          starts.push([...calls]);

          return [
            { domain: 'light', services: { turn_on: {}, turn_off: {} } },
            { domain: 'esphome', services: firmware ? ESPHOME_ACTIONS : {} },
          ];
        },
      },
      ring: async () => state.ring,
      tokens: async () => {
        counts.tokens++;

        return state.tokens;
      },
      watchTheme: (changed) => {
        themeListeners.add(changed);

        return () => themeListeners.delete(changed);
      },
      debounceMs: 10,
      retry: { first: 300, max: 300 },
    });

  const sync = open();

  cleanup.push(home.stop, live.close, sync.close);

  const changeTheme = (tokens: Record<string, string>) => {
    state.tokens = tokens;

    for (const listener of themeListeners) listener();
  };

  // oxlint-disable-next-line visor/comments -- the sync asks Home Assistant for its services first, one sync at a time
  /**
   * What had been sent once the sync `cause` starts finishes: an unchanged theme starts one more
   * sync, and what had been sent when that one asks for the services is everything before it.
   */
  const syncAfter = async (cause: () => unknown) => {
    const before = starts.length;

    await cause();
    await eventually(() => starts.length > before, { message: 'No sync ran.' });

    const after = starts.length;

    changeTheme(state.tokens);

    return eventually(() => starts[after], { message: 'The sync never finished.' });
  };

  let probes = 0;

  const heardAll = async () => {
    const heard = changeHeard(live, 'light.ceiling');

    home.change('light.ceiling', 'on', { probe: ++probes });
    await heard;
  };

  return { home, sync, calls, state, counts, changeTheme, syncAfter, heardAll };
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

test('a disabled LED Ring light is never themed', async () => {
  const { sync, syncAfter } = await fixture({
    entities: HOME.entities.map((entity) => ({ ...entity, disabled_by: 'user' })),
  });

  expect(await syncAfter(() => sync.refresh())).toEqual([]);
});

test('an ESPHome LED strip named LED Ring is never a ring, wherever it is', async () => {
  const strip = {
    entity_id: 'light.porch_led_ring',
    device_id: 'dev-porch',
    platform: 'esphome',
    original_name: 'LED Ring',
  };

  const homes = [
    {
      entities: [strip],
      devices: [{ id: 'dev-porch', manufacturer: 'Espressif', model: 'esp32dev' }],
    },
    {
      entities: [
        strip,
        { entity_id: 'assist_satellite.hall', device_id: 'dev-other', platform: 'esphome' },
        { entity_id: 'assist_satellite.porch', device_id: 'dev-porch', platform: 'wyoming' },
      ],
      devices: [{ id: 'dev-porch' }, { id: 'dev-other' }],
    },
  ];

  for (const registry of homes) {
    const { sync, syncAfter } = await fixture({
      ...registry,
      states: { 'light.porch_led_ring': { s: 'off', a: {} } },
    });

    expect(await syncAfter(() => sync.refresh())).toEqual([]);
  }
});

test('an accent that is not plain hex leaves the rings alone', async () => {
  const { sync, counts, changeTheme, syncAfter } = await fixture({
    tokens: { ...ONE_DARK, accent: 'rgba(122, 51, 215, 0.5)' },
  });

  await sync.refresh();
  await eventually(() => counts.tokens > 0, { message: 'The theme was never read.' });

  expect(await syncAfter(() => changeTheme(ONE_DARK))).toEqual(
    RINGS.flatMap((id) => themedOff(id)),
  );
});

test('when Home Assistant connects, each ring takes the accent, then turns off for idle', async () => {
  const { sync, calls, changeTheme, syncAfter, heardAll } = await fixture();

  await sync.refresh();
  await eventually(() => calls.length === 6);
  await heardAll();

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

test("Visor's firmware also gets the accent and danger colors through its action", async () => {
  const { sync, calls } = await fixture({ firmware: true });

  await sync.refresh();

  await eventually(() => calls.length === 7);
  expect(calls[0]).toEqual({
    domain: 'esphome',
    service: 'kitchen_voice_set_visor_palette',
    data: { accent: TEAL, danger: [255, 142, 135], warning: [], info: [] },
  });
});

test('a danger color that is not plain hex still themes the rings, without the firmware action', async () => {
  const { sync, calls, changeTheme, syncAfter, heardAll } = await fixture({ firmware: true });

  await sync.refresh();
  await eventually(() => calls.length === 7);
  await heardAll();
  calls.length = 0;

  const sent = await syncAfter(() => changeTheme({ ...LIGHT, danger: 'rgba(189, 14, 51, 0.5)' }));

  expect(sent).toEqual(RINGS.flatMap((id) => themedOff(id, PURPLE)));
});

test('a ring Home Assistant refuses holds no other ring back and is retried slowly', async () => {
  const { sync, calls } = await fixture({ firmware: true, failing: ['light.office_halo'] });

  await sync.refresh();
  await eventually(() => callsTo(calls, 'light.office_halo').length === 2, {
    message: 'The refused ring was never retried.',
  });

  expect(callsTo(calls, 'light.kitchen_voice_led_ring')).toEqual(
    themedOff('light.kitchen_voice_led_ring'),
  );
  expect(calls.filter(({ domain }) => domain === 'esphome')).toHaveLength(1);
  expect(calls).toHaveLength(1 + 2 + 2 + 1 + 1);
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
  const { home, sync, calls, counts, changeTheme, state } = await fixture({
    ring: VOICE_PE_RING_DEFAULT,
  });

  await sync.refresh();
  changeTheme(LIGHT);
  expect(counts.retained).toBe(0);
  expect(home.connections()).toBe(0);

  state.ring = { ...VOICE_PE_RING_DEFAULT, enabled: true };
  await sync.refresh();
  await eventually(() => calls.length === 6);

  state.ring = VOICE_PE_RING_DEFAULT;
  await sync.refresh();
  await eventually(() => home.open() === 0, { message: 'It held on to Home Assistant.' });

  calls.length = 0;
  changeTheme(ONE_DARK);
  expect(calls).toEqual([]);
});
