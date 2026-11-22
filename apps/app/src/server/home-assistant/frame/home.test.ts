import { afterEach, expect, test } from 'bun:test';

import { type FrameHomeCall, FrameHomeSchema } from '@visor/shared/frame';
import { FrameMediaQueueSchema } from '@visor/shared/frame-devices';
import type { FrameIconName } from '@visor/shared/frame-icons';
import { eventually } from '@visor/testing/eventually.fixture';

import { changeHeard, FAKE_TOKEN, type FakeHomeOptions, startFakeHome } from '../fake-home.fixture';
import { createHomeAssistantLive } from '../live';
import { createFrameHome } from './home';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const HOME = {
  areas: [
    { area_id: 'kitchen', name: 'Kitchen', icon: 'mdi:silverware-fork-knife' },
    { area_id: 'garage', name: 'Garage', icon: 'mdi:rocket' },
    { area_id: 'front_door', name: 'Entry', icon: 'mdi:door' },
  ],
  devices: [
    { id: 'dev-ceiling', area_id: 'kitchen' },
    { id: 'dev-doorbell', area_id: 'front_door' },
    { id: 'dev-coffee', area_id: 'kitchen' },
    { id: 'dev-lock' },
  ],
  entities: [
    { entity_id: 'light.ceiling', device_id: 'dev-ceiling' },
    { entity_id: 'cover.garage_door', area_id: 'garage' },
    { entity_id: 'camera.front_gate_doorbell', device_id: 'dev-doorbell' },
    { entity_id: 'switch.coffee', device_id: 'dev-coffee' },
    { entity_id: 'sensor.coffee_power', device_id: 'dev-coffee' },
    { entity_id: 'media_player.living', platform: 'music_assistant' },
    { entity_id: 'lock.front', device_id: 'dev-lock' },
    { entity_id: 'sensor.front_battery', device_id: 'dev-lock' },
    { entity_id: 'binary_sensor.front_door', device_id: 'dev-lock' },
  ],
  states: {
    'light.ceiling': {
      s: 'on',
      a: {
        friendly_name: 'Ceiling',
        brightness: 128,
        color_temp_kelvin: 2700,
        min_color_temp_kelvin: 2000,
        max_color_temp_kelvin: 6500,
      },
    },
    'climate.hall': {
      s: 'heat',
      a: {
        friendly_name: 'Hall thermostat',
        current_temperature: 68,
        temperature: 70,
        min_temp: 45,
        max_temp: 90,
        hvac_modes: ['off', 'heat', 'cool'],
        hvac_action: 'heating',
        fan_modes: ['auto', 'on'],
        fan_mode: 'auto',
      },
    },
    'lock.front': { s: 'locked', a: { friendly_name: 'Front door' } },
    'cover.garage_door': {
      s: 'closed',
      a: { friendly_name: 'Garage door', device_class: 'garage' },
    },
    'cover.blinds': {
      s: 'open',
      // Open, close, set position, stop and set tilt: Home Assistant's 1, 2, 4, 8 and 128.
      a: {
        friendly_name: 'Blinds',
        device_class: 'blind',
        supported_features: 143,
        current_position: 50,
        current_tilt_position: 30,
      },
    },
    'fan.ceiling': {
      s: 'on',
      // Speed, oscillation, direction and presets: 1, 2, 4 and 8.
      a: {
        friendly_name: 'Ceiling fan',
        supported_features: 15,
        percentage: 50,
        percentage_step: 25,
        oscillating: true,
        direction: 'forward',
        preset_mode: 'breeze',
        preset_modes: ['breeze', 'sleep'],
      },
    },
    'fan.plain': { s: 'off', a: { friendly_name: 'Plain fan', supported_features: 0 } },
    'sensor.front_battery': { s: '82', a: { device_class: 'battery', unit_of_measurement: '%' } },
    'binary_sensor.front_door': { s: 'off', a: { device_class: 'door' } },
    'sensor.outside': { s: '41', a: { friendly_name: 'Outside', unit_of_measurement: '°F' } },
    'switch.fountain': { s: 'off', a: { friendly_name: 'Fountain' } },
    // Music Assistant's: pause, seek, volume, skip, shuffle, repeat and grouping.
    'media_player.living': {
      s: 'playing',
      a: {
        friendly_name: 'Living Room',
        supported_features: 1 + 2 + 4 + 16 + 32 + 32_768 + 262_144 + 524_288,
        media_title: 'Holocene',
        media_artist: 'Bon Iver',
        media_album_name: 'Bon Iver',
        media_duration: 336,
        media_position: 134,
        media_position_updated_at: '2026-11-12T19:40:00+00:00',
        app_name: 'Spotify',
        entity_picture: '/api/media_player_proxy/media_player.living?token=secret&cache=1',
        volume_level: 0.45,
        is_volume_muted: false,
        shuffle: false,
        repeat: 'all',
        group_members: ['media_player.living', 'media_player.kitchen'],
      },
    },
    // Only plays and pauses.
    'media_player.kitchen': {
      s: 'paused',
      a: { friendly_name: 'Kitchen', supported_features: 1 },
    },
    'media_player.office': {
      s: 'idle',
      a: { friendly_name: 'Office', supported_features: 524_288 },
    },
    'automation.night': { s: 'on', a: { friendly_name: 'Night' } },
    'switch.coffee': { s: 'on', lc: 1_000, a: { friendly_name: 'Coffee maker' } },
    'sensor.coffee_power': {
      s: '1200',
      a: { friendly_name: 'Coffee power', device_class: 'power', unit_of_measurement: 'W' },
    },
    'scene.movie': {
      s: '2026-11-12T19:00:00+00:00',
      a: {
        friendly_name: 'Movie night',
        entity_id: ['light.ceiling', 'cover.blinds', 'light.gone'],
      },
    },
    'alarm_control_panel.home': {
      s: 'disarmed',
      lc: 2_000,
      // Arm home and away, Home Assistant's features 1 and 2, with a number code to arm too.
      a: { friendly_name: 'Home alarm', supported_features: 3, code_format: 'number' },
    },
    'person.resident': {
      s: 'home',
      lc: 3_000,
      a: { friendly_name: 'Chell', source: 'device_tracker.resident_phone' },
    },
    // A phone's battery as a tracker can report it, a whole percent on the frame.
    'device_tracker.resident_phone': { s: 'home', a: { battery_level: 76.4 } },
  },
};

const PINNED = [
  'light.ceiling',
  'climate.hall',
  'lock.front',
  'cover.garage_door',
  'cover.blinds',
  'sensor.outside',
];

const fixture = async ({
  pinned = PINNED,
  time = { now: 1_000_000 },
  areaIcons = {} as Record<string, FrameIconName>,
  cameras = [] as string[],
  commands = undefined as FakeHomeOptions['commands'],
  statistics = undefined as FakeHomeOptions['statistics'],
} = {}) => {
  const home = startFakeHome({ ...HOME, commands, statistics });

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    idleMs: 30,
  });

  const calls: { domain: string; service: string; data: Record<string, unknown> }[] = [];

  const art: string[] = [];

  const frame = createFrameHome({
    live,
    client: {
      image: async () => new Uint8Array(),
      mediaArt: async (id) => {
        art.push(id);

        return { bytes: new Uint8Array([1, 2, 3]), type: 'image/jpeg' };
      },
      callService: async (domain, service, data) => {
        calls.push({ domain, service, data });

        return [];
      },
    },
    pinned: () => pinned,
    areaIcons: () => areaIcons,
    cameras: () => cameras,
    now: () => time.now,
  });

  cleanup.push(home.stop, live.close, frame.close);

  const release = live.retain();

  cleanup.push(release);
  await eventually(() => live.connected());

  return { home, live, frame, calls, art, time };
};

test("an area chip's icon is the owner's pick, else Home Assistant's", async () => {
  const { frame } = await fixture({ areaIcons: { kitchen: 'lamp', garage: 'car' } });

  expect(frame.snapshot().areas).toEqual([
    { id: 'kitchen', name: 'Kitchen', icon: 'lamp' },
    { id: 'garage', name: 'Garage', icon: 'car' },
  ]);
});

test("a camera card's room is a chip too, though no entity card is in it", async () => {
  const { frame } = await fixture({ cameras: ['camera.front_gate_doorbell'] });

  expect(frame.snapshot().areas).toContainEqual({
    id: 'front_door',
    name: 'Entry',
    icon: 'door-closed',
  });
});

test('the snapshot holds only pinned entities, in order, mapped for the frame', async () => {
  const { frame } = await fixture();
  const snapshot = frame.snapshot();

  expect(FrameHomeSchema.safeParse(snapshot).success).toBe(true);
  expect(snapshot.connected).toBe(true);
  expect(snapshot.entities.map(({ id }) => id)).toEqual(PINNED);
  // Home Assistant's kitchen icon maps to the frame's; a rocket has no match, so no icon.
  expect(snapshot.areas).toEqual([
    { id: 'kitchen', name: 'Kitchen', icon: 'utensils' },
    { id: 'garage', name: 'Garage' },
  ]);

  const [light, climate, lock, garage, blinds, sensor] = snapshot.entities;

  expect(light).toEqual({
    id: 'light.ceiling',
    kind: 'light',
    name: 'Ceiling',
    area: 'kitchen',
    state: 'on',
    sensitive: false,
    dimmable: false,
    brightness: 50,
    colorTemp: 2700,
    minColorTemp: 2000,
    maxColorTemp: 6500,
  });
  expect(climate).toMatchObject({
    kind: 'climate',
    current: 68,
    target: 70,
    unit: '°F',
    hvacAction: 'heating',
    hvacModes: ['off', 'heat', 'cool'],
    fanMode: 'auto',
  });
  expect(lock).toMatchObject({ kind: 'lock', sensitive: true });
  expect(garage).toMatchObject({
    kind: 'cover',
    sensitive: true,
    deviceClass: 'garage',
    area: 'garage',
    canStop: false,
  });
  expect(blinds).toMatchObject({ kind: 'cover', sensitive: false, canStop: true });
  expect(sensor).toMatchObject({ kind: 'sensor', state: '41', unit: '°F' });
});

test('changes to unpinned entities never reach subscribers; pinned ones do, right away', async () => {
  const { home, live, frame } = await fixture();
  let heard = 0;
  let reads = 0;

  frame.subscribe(() => heard++);

  // Counts snapshot work: each snapshot reads every pinned entity's state.
  const entities = live.entities.bind(live);

  live.entities = () => {
    reads++;

    return entities();
  };

  const fountain = changeHeard(live, 'switch.fountain');

  home.change('switch.fountain', 'on');
  await fountain;
  expect(reads).toBe(0);
  expect(heard).toBe(0);

  home.change('light.ceiling', 'on', { brightness: 255 });
  await eventually(() => heard === 1, { timeout: 200 });
  home.change('light.ceiling', 'on', { brightness: 26 });
  await eventually(() => heard === 2, { timeout: 200 });
  expect(frame.snapshot().entities[0]?.brightness).toBe(10);

  // A pinned entity reporting what it already said changes nothing the frame draws.
  const again = changeHeard(live, 'light.ceiling');

  home.change('light.ceiling', 'on', { brightness: 26 });
  await again;
  expect(heard).toBe(2);
});

test('the picker catalog lists every entity the frame can show, with areas and state', async () => {
  const { frame } = await fixture();
  const catalog = await frame.catalog();

  expect(catalog.connected).toBe(true);
  expect(catalog.entities.map(({ id }) => id)).not.toContain('automation.night');
  expect(catalog.entities).toContainEqual({
    id: 'light.ceiling',
    kind: 'light',
    name: 'Ceiling',
    area: 'kitchen',
    state: 'on',
  });
  expect(catalog.entities).toContainEqual({
    id: 'sensor.outside',
    kind: 'sensor',
    name: 'Outside',
    state: '41',
    unit: '°F',
  });
  expect(catalog.areas.map(({ name }) => name)).toEqual(['Entry', 'Garage', 'Kitchen']);
});

const call = (input: Partial<FrameHomeCall> & Pick<FrameHomeCall, 'entity' | 'service'>) => input;

test('lights, climate, locking and scenes map to Home Assistant services without asking', async () => {
  const { frame, calls } = await fixture({
    pinned: [...PINNED, 'switch.fountain'],
  });

  expect(
    await frame.call(
      call({
        entity: 'light.ceiling',
        service: 'turn_on',
        data: { brightness: 40, colorTemp: 3000 },
      }),
    ),
  ).toEqual({ status: 'done' });
  await frame.call(
    call({ entity: 'climate.hall', service: 'set_temperature', data: { temperature: 72 } }),
  );
  await frame.call(
    call({ entity: 'climate.hall', service: 'set_hvac_mode', data: { mode: 'cool' } }),
  );
  await frame.call(call({ entity: 'lock.front', service: 'lock' }));
  await frame.call(call({ entity: 'switch.fountain', service: 'toggle' }));

  expect(calls).toEqual([
    {
      domain: 'light',
      service: 'turn_on',
      data: { entity_id: 'light.ceiling', brightness_pct: 40, color_temp_kelvin: 3000 },
    },
    {
      domain: 'climate',
      service: 'set_temperature',
      data: { entity_id: 'climate.hall', temperature: 72 },
    },
    {
      domain: 'climate',
      service: 'set_hvac_mode',
      data: { entity_id: 'climate.hall', hvac_mode: 'cool' },
    },
    { domain: 'lock', service: 'lock', data: { entity_id: 'lock.front' } },
    { domain: 'switch', service: 'toggle', data: { entity_id: 'switch.fountain' } },
  ]);
});

test('calls the frame may not make are refused before reaching Home Assistant', async () => {
  const { frame, calls } = await fixture();

  const refusals = [
    [call({ entity: 'switch.fountain', service: 'turn_on' }), 'not-found'],
    [call({ entity: 'light.ceiling', service: 'unlock' }), 'invalid-request'],
    [call({ entity: 'sensor.outside', service: 'turn_on' }), 'invalid-request'],
    [
      call({ entity: 'climate.hall', service: 'set_hvac_mode', data: { mode: 'dry' } }),
      'invalid-request',
    ],
    [call({ entity: 'climate.hall', service: 'set_temperature' }), 'invalid-request'],
    [call({ entity: 'lock.front', service: 'lock', data: { brightness: 10 } }), 'invalid-request'],
  ] as const;

  for (const [request, code] of refusals)
    await expect(frame.call(request)).rejects.toMatchObject({ code });

  expect(calls).toEqual([]);
});

test('a temperature outside what the thermostat accepts is refused', async () => {
  const { frame, calls } = await fixture();

  for (const temperature of [40, 91])
    await expect(
      frame.call(
        call({ entity: 'climate.hall', service: 'set_temperature', data: { temperature } }),
      ),
    ).rejects.toMatchObject({
      code: 'invalid-request',
      message: 'Choose a temperature from 45 to 90.',
    });

  await frame.call(
    call({ entity: 'climate.hall', service: 'set_temperature', data: { temperature: 90 } }),
  );
  expect(calls).toEqual([
    {
      domain: 'climate',
      service: 'set_temperature',
      data: { entity_id: 'climate.hall', temperature: 90 },
    },
  ]);
});

test('unlocking asks first and runs only with its own fresh token, once', async () => {
  const { frame, calls, time } = await fixture();
  const unlock = call({ entity: 'lock.front', service: 'unlock' });
  const asked = await frame.call(unlock);

  expect(asked).toMatchObject({
    status: 'confirm',
    title: 'Unlock Front door?',
    body: 'Anyone can open it until it locks again.',
    label: 'Unlock',
  });
  expect(calls).toEqual([]);

  if (asked.status !== 'confirm') throw new Error('Expected a confirmation.');

  await expect(frame.call({ ...unlock, confirm: 'not-a-token' })).rejects.toMatchObject({
    code: 'stale',
  });
  expect(await frame.call({ ...unlock, confirm: asked.confirm })).toEqual({ status: 'done' });
  expect(calls).toEqual([{ domain: 'lock', service: 'unlock', data: { entity_id: 'lock.front' } }]);

  // Spent.
  await expect(frame.call({ ...unlock, confirm: asked.confirm })).rejects.toMatchObject({
    code: 'stale',
  });

  // Expired.
  const late = await frame.call(unlock);

  time.now += 31_000;

  if (late.status !== 'confirm') throw new Error('Expected a confirmation.');

  await expect(frame.call({ ...unlock, confirm: late.confirm })).rejects.toMatchObject({
    code: 'stale',
  });
  expect(calls).toHaveLength(1);
});

test('a token is bound to its entity and service, and a garage door asks before opening', async () => {
  const { frame, calls } = await fixture();
  const open = call({ entity: 'cover.garage_door', service: 'open_cover' });
  const asked = await frame.call(open);

  expect(asked).toMatchObject({ status: 'confirm', title: 'Open Garage door?', label: 'Open' });

  if (asked.status !== 'confirm') throw new Error('Expected a confirmation.');

  // Spending it on another call fails, and spends it.
  await expect(
    frame.call({ entity: 'lock.front', service: 'unlock', confirm: asked.confirm }),
  ).rejects.toMatchObject({ code: 'stale' });
  await expect(frame.call({ ...open, confirm: asked.confirm })).rejects.toMatchObject({
    code: 'stale',
  });

  // Blinds aren't sensitive.
  expect(await frame.call(call({ entity: 'cover.blinds', service: 'close_cover' }))).toEqual({
    status: 'done',
  });
  expect(calls).toEqual([
    { domain: 'cover', service: 'close_cover', data: { entity_id: 'cover.blinds' } },
  ]);
});

test('a cover stops partway at once, even a garage door, but only one that says it can', async () => {
  const { home, live, frame, calls } = await fixture();

  // The garage door has no stop button on its card, so the server refuses one too.
  await expect(
    frame.call({ entity: 'cover.garage_door', service: 'stop_cover' }),
  ).rejects.toMatchObject({ code: 'invalid-request' });

  // Open, close and stop: Home Assistant's 1, 2 and 8.
  home.change('cover.garage_door', 'opening', { supported_features: 11 });
  await eventually(() => live.entities().get('cover.garage_door')?.state === 'opening');
  expect(frame.snapshot().entities.find(({ id }) => id === 'cover.garage_door')?.canStop).toBe(
    true,
  );

  for (const entity of ['cover.blinds', 'cover.garage_door'])
    expect(await frame.call({ entity, service: 'stop_cover' })).toEqual({ status: 'done' });

  expect(calls.map(({ service, data }) => [service, data.entity_id])).toEqual([
    ['stop_cover', 'cover.blinds'],
    ['stop_cover', 'cover.garage_door'],
  ]);

  // Stopping is for covers only.
  await expect(frame.call({ entity: 'light.ceiling', service: 'stop_cover' })).rejects.toThrow();
});

const KINDS = ['switch.coffee', 'scene.movie', 'alarm_control_panel.home', 'person.resident'];

test("a switch's power, a scene's entities and a person's battery come with their cards", async () => {
  const { frame } = await fixture({ pinned: KINDS });
  const [coffee, movie, alarm, chell] = frame.snapshot().entities;

  expect(coffee).toMatchObject({
    kind: 'switch',
    since: new Date(1_000_000).toISOString(),
    power: { value: 1200, unit: 'W' },
  });
  // An entity Home Assistant no longer has is left out.
  expect(movie).toMatchObject({
    kind: 'scene',
    members: [
      { id: 'light.ceiling', name: 'Ceiling', state: 'on' },
      { id: 'cover.blinds', name: 'Blinds', state: 'open' },
    ],
  });
  expect(movie?.since).toBeUndefined();
  expect(alarm).toMatchObject({
    kind: 'alarm',
    sensitive: true,
    armModes: ['home', 'away'],
    code: 'number',
    codeToArm: true,
  });
  expect(chell).toMatchObject({ kind: 'person', state: 'home', battery: 76 });
  expect(() => FrameHomeSchema.parse(frame.snapshot())).not.toThrow();
});

test("a change to a switch's power sensor reaches subscribers", async () => {
  const { frame, home } = await fixture({ pinned: KINDS });
  let heard = 0;

  cleanup.push(frame.subscribe(() => heard++));
  home.change('sensor.coffee_power', '5');

  await eventually(() => heard > 0);
  expect(frame.snapshot().entities[0]?.power).toEqual({ value: 5, unit: 'W' });
});

test('an alarm arms at once, only the ways it offers, and asks before disarming', async () => {
  const { frame, calls } = await fixture({ pinned: KINDS });
  const entity = 'alarm_control_panel.home';

  expect(await frame.call({ entity, service: 'alarm_arm_away', data: { code: '1234' } })).toEqual({
    status: 'done',
  });
  await expect(frame.call({ entity, service: 'alarm_arm_night' })).rejects.toMatchObject({
    code: 'invalid-request',
  });

  const disarm = call({ entity, service: 'alarm_disarm', data: { code: '1234' } });
  const asked = await frame.call(disarm);

  expect(asked).toMatchObject({ status: 'confirm', title: 'Disarm Home alarm?', label: 'Disarm' });

  if (asked.status !== 'confirm') throw new Error('Expected a confirmation.');

  // The token is bound to the code it was asked with.
  await expect(
    frame.call({ ...disarm, data: { code: '9999' }, confirm: asked.confirm }),
  ).rejects.toMatchObject({ code: 'stale' });

  const again = await frame.call(disarm);

  if (again.status !== 'confirm') throw new Error('Expected a confirmation.');

  expect(await frame.call({ ...disarm, confirm: again.confirm })).toEqual({ status: 'done' });
  expect(calls).toEqual([
    {
      domain: 'alarm_control_panel',
      service: 'alarm_arm_away',
      data: { entity_id: entity, code: '1234' },
    },
    {
      domain: 'alarm_control_panel',
      service: 'alarm_disarm',
      data: { entity_id: entity, code: '1234' },
    },
  ]);

  // A person is read only, and an alarm takes nothing but its code.
  await expect(frame.call({ entity: 'person.resident', service: 'turn_on' })).rejects.toThrow();
  await expect(
    frame.call({ entity, service: 'alarm_arm_home', data: { mode: 'away' } }),
  ).rejects.toThrow();
});

const SPEAKERS = [...PINNED, 'media_player.living', 'media_player.kitchen'];

test("a speaker carries what its view shows, and its artwork's version but never the picture's token", async () => {
  const { frame } = await fixture({ pinned: SPEAKERS });

  const living = frame.snapshot().entities.find(({ id }) => id === 'media_player.living');

  expect(living).toMatchObject({
    kind: 'media',
    mediaTitle: 'Holocene',
    mediaArtist: 'Bon Iver',
    mediaAlbum: 'Bon Iver',
    mediaDuration: 336,
    mediaPosition: 134,
    mediaPositionAt: '2026-11-12T19:40:00.000Z',
    mediaSource: 'Spotify',
    volume: 45,
    muted: false,
    shuffle: false,
    repeat: 'all',
    groupMembers: ['media_player.living', 'media_player.kitchen'],
    mediaControls: ['seek', 'volume', 'shuffle', 'repeat', 'group'],
  });
  expect(living?.mediaArt).toMatch(/^[a-z0-9]+$/);
  expect(JSON.stringify(frame.snapshot())).not.toContain('secret');
  expect(FrameHomeSchema.safeParse(frame.snapshot()).success).toBe(true);

  const kitchen = frame.snapshot().entities.find(({ id }) => id === 'media_player.kitchen');

  expect(kitchen?.mediaControls).toEqual([]);
  expect(kitchen?.mediaArt).toBeUndefined();
});

test("a speaker's volume, seek, shuffle, repeat and group map to Home Assistant's services", async () => {
  const { frame, calls } = await fixture({ pinned: SPEAKERS });
  const entity = 'media_player.living';

  await frame.call({ entity, service: 'volume_set', data: { volume: 60 } });
  await frame.call({ entity, service: 'media_seek', data: { position: 200 } });
  await frame.call({ entity, service: 'shuffle_set', data: { shuffle: true } });
  await frame.call({ entity, service: 'repeat_set', data: { mode: 'one' } });
  await frame.call({
    entity,
    service: 'join',
    data: { members: ['media_player.kitchen'] },
  });
  await frame.call({ entity: 'media_player.living', service: 'unjoin' });

  expect(calls).toEqual([
    {
      domain: 'media_player',
      service: 'volume_set',
      data: { entity_id: entity, volume_level: 0.6 },
    },
    {
      domain: 'media_player',
      service: 'media_seek',
      data: { entity_id: entity, seek_position: 200 },
    },
    {
      domain: 'media_player',
      service: 'shuffle_set',
      data: { entity_id: entity, shuffle: true },
    },
    {
      domain: 'media_player',
      service: 'repeat_set',
      data: { entity_id: entity, repeat: 'one' },
    },
    {
      domain: 'media_player',
      service: 'join',
      data: { entity_id: entity, group_members: ['media_player.kitchen'] },
    },
    { domain: 'media_player', service: 'unjoin', data: { entity_id: entity } },
  ]);
});

test("a speaker's view is refused what it can't do, and joins only pinned speakers", async () => {
  const { frame, calls } = await fixture({ pinned: SPEAKERS });
  const living = 'media_player.living';

  const refusals = [
    // The kitchen speaker only plays and pauses.
    [
      call({
        entity: 'media_player.kitchen',
        service: 'volume_set',
        data: { volume: 20 },
      }),
      'invalid-request',
    ],
    [call({ entity: living, service: 'media_seek', data: { position: 400 } }), 'invalid-request'],
    [call({ entity: living, service: 'repeat_set', data: { mode: 'twice' } }), 'invalid-request'],
    [call({ entity: living, service: 'volume_set' }), 'invalid-request'],
    [
      call({
        entity: living,
        service: 'volume_set',
        data: { volume: 20, mode: 'all' },
      }),
      'invalid-request',
    ],
    [call({ entity: living, service: 'join', data: { members: [living] } }), 'invalid-request'],
    [
      call({
        entity: living,
        service: 'join',
        data: { members: ['media_player.office'] },
      }),
      'not-found',
    ],
    [
      call({
        entity: 'light.ceiling',
        service: 'volume_set',
        data: { volume: 20 },
      }),
      'invalid-request',
    ],
  ] as const;

  for (const [request, code] of refusals)
    await expect(frame.call(request)).rejects.toMatchObject({ code });

  expect(calls).toEqual([]);
});

test("a speaker's queue is Music Assistant's next item; other speakers have none", async () => {
  const commands: FakeHomeOptions['commands'] = (message, send) => {
    if (message.type !== 'call_service' || message.service !== 'get_queue') return false;

    send({
      id: message.id,
      type: 'result',
      success: true,
      result: {
        response: {
          'media_player.living': {
            current_item: { name: 'Holocene', duration: 336 },
            next_item: {
              name: 'Bon Iver - Towers',
              duration: 188,
              media_item: { name: 'Towers', artists: [{ name: 'Bon Iver' }] },
            },
          },
        },
      },
    });

    return true;
  };

  const { frame, home } = await fixture({ pinned: SPEAKERS, commands });

  expect(FrameMediaQueueSchema.parse(await frame.mediaQueue('media_player.living'))).toEqual({
    items: [{ title: 'Towers', artist: 'Bon Iver', duration: 188 }],
  });
  expect(await frame.mediaQueue('media_player.kitchen')).toEqual({ items: [] });
  expect(home.received.filter(({ service }) => service === 'get_queue')).toHaveLength(1);
  await expect(frame.mediaQueue('media_player.office')).rejects.toMatchObject({
    code: 'not-found',
  });
});

test("a speaker's artwork is fetched only for the version it plays now", async () => {
  const { frame, art } = await fixture({ pinned: SPEAKERS });

  const version = frame
    .snapshot()
    .entities.find(({ id }) => id === 'media_player.living')?.mediaArt;

  expect((await frame.mediaArt('media_player.living', version ?? '')).type).toBe('image/jpeg');
  await expect(frame.mediaArt('media_player.living', 'old')).rejects.toMatchObject({
    code: 'not-found',
  });
  await expect(frame.mediaArt('media_player.office', 'old')).rejects.toMatchObject({
    code: 'not-found',
  });
  expect(art).toEqual(['media_player.living']);
});

test("a pinned sensor's longer range is read once for a few minutes, and only for pinned sensors", async () => {
  const { frame, home, time } = await fixture({
    time: { now: Date.UTC(2026, 10, 12) },
    statistics: {
      'sensor.outside': [{ start: Date.UTC(2026, 10, 11), mean: 40 }],
    },
  });

  const asked = () =>
    home.received.filter(({ type }) => type === 'recorder/statistics_during_period').length;

  expect((await frame.sensorRange('sensor.outside', '7')).points.at(-1)?.[1]).toBe(40);
  await frame.sensorRange('sensor.outside', '7');
  expect(asked()).toBe(1);

  time.now += 6 * 60_000;
  await frame.sensorRange('sensor.outside', '7');
  expect(asked()).toBe(2);

  expect(() => frame.sensorRange('sensor.unpinned', '7')).toThrow();
});

test("covers and fans carry only what they report, and a lock its device's door and battery", async () => {
  const { frame } = await fixture({ pinned: [...PINNED, 'fan.ceiling', 'fan.plain'] });
  const byId = new Map(frame.snapshot().entities.map((entity) => [entity.id, entity]));

  expect(byId.get('cover.blinds')).toMatchObject({ position: 50, tilt: 30 });
  expect(byId.get('cover.garage_door')).not.toHaveProperty('position');
  expect(byId.get('fan.ceiling')).toMatchObject({
    percentage: 50,
    speeds: 4,
    oscillating: true,
    direction: 'forward',
    preset: 'breeze',
    presets: ['breeze', 'sleep'],
  });
  expect(byId.get('fan.plain')).toEqual({
    id: 'fan.plain',
    kind: 'fan',
    name: 'Plain fan',
    state: 'off',
    sensitive: false,
  });
  expect(byId.get('lock.front')).toMatchObject({ battery: 82, doorOpen: false });
});

test("a cover's position and tilt and a fan's speed, swing, direction and preset map to Home Assistant", async () => {
  const { frame, calls } = await fixture({ pinned: [...PINNED, 'fan.ceiling'] });

  const requests = [
    call({ entity: 'cover.blinds', service: 'set_cover_position', data: { position: 75 } }),
    call({ entity: 'cover.blinds', service: 'set_cover_tilt_position', data: { position: 100 } }),
    call({ entity: 'fan.ceiling', service: 'set_percentage', data: { percentage: 25 } }),
    call({ entity: 'fan.ceiling', service: 'oscillate', data: { oscillating: false } }),
    call({ entity: 'fan.ceiling', service: 'set_direction', data: { mode: 'reverse' } }),
    call({ entity: 'fan.ceiling', service: 'set_preset_mode', data: { mode: 'sleep' } }),
  ];

  for (const request of requests) expect(await frame.call(request)).toEqual({ status: 'done' });

  expect(calls).toEqual([
    {
      domain: 'cover',
      service: 'set_cover_position',
      data: { entity_id: 'cover.blinds', position: 75 },
    },
    {
      domain: 'cover',
      service: 'set_cover_tilt_position',
      data: { entity_id: 'cover.blinds', tilt_position: 100 },
    },
    {
      domain: 'fan',
      service: 'set_percentage',
      data: { entity_id: 'fan.ceiling', percentage: 25 },
    },
    { domain: 'fan', service: 'oscillate', data: { entity_id: 'fan.ceiling', oscillating: false } },
    {
      domain: 'fan',
      service: 'set_direction',
      data: { entity_id: 'fan.ceiling', direction: 'reverse' },
    },
    {
      domain: 'fan',
      service: 'set_preset_mode',
      data: { entity_id: 'fan.ceiling', preset_mode: 'sleep' },
    },
  ]);
});

test('a cover or fan is refused what it says it can’t do, and a garage door asks before moving', async () => {
  const { frame, calls } = await fixture({ pinned: [...PINNED, 'fan.ceiling', 'fan.plain'] });

  const refusals = [
    call({ entity: 'fan.plain', service: 'set_percentage', data: { percentage: 50 } }),
    call({ entity: 'fan.plain', service: 'oscillate', data: { oscillating: true } }),
    call({ entity: 'fan.ceiling', service: 'set_direction', data: { mode: 'sideways' } }),
    call({ entity: 'fan.ceiling', service: 'set_preset_mode', data: { mode: 'turbo' } }),
    call({ entity: 'fan.ceiling', service: 'set_percentage' }),
    call({ entity: 'cover.blinds', service: 'set_cover_position' }),
    call({ entity: 'cover.blinds', service: 'set_percentage', data: { percentage: 5 } }),
    call({
      entity: 'cover.garage_door',
      service: 'set_cover_tilt_position',
      data: { position: 5 },
    }),
  ];

  for (const request of refusals)
    await expect(frame.call(request)).rejects.toMatchObject({ code: 'invalid-request' });

  expect(calls).toEqual([]);
});
