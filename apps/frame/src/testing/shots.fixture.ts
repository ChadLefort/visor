import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  DEFAULT_FRAME_LAYOUT,
  type FrameAlbum,
  type FrameCard,
  type FrameEntity,
  type FrameEntityCatalog,
  type FrameHistory,
  type FrameHome,
  type FrameLayout,
  type FrameScreen,
  type FrameSettingsView,
  type FrameToday,
} from '@visor/shared/frame';
import type { FrameCameras } from '@visor/shared/frame-camera';
import type { FrameServers } from '@visor/shared/frame-servers';

import { fixtureServer, fixtureVoice, fixtureWeather, type ServerSample } from './sections.fixture';

// The site's and docs' screenshots of the frame: the Aperture Science Enrichment Center's frame,
// made up from end to end, dated from the demo's instant. Nothing here is anyone's real home.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MIB = 1024 ** 2;

const at = (now: number, hours: number) => new Date(now + hours * HOUR).toISOString();

const day = (now: number, days: number, timeZone?: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(now + days * 24 * HOUR);

const shotToday = (now: number, timeZone?: string): FrameToday => ({
  weather: { temperature: 48, unit: '°F', condition: 'partlycloudy', high: 54, low: 39 },
  events: [
    {
      id: 'standup',
      title: 'Enrichment standup',
      start: at(now, 0.4),
      end: at(now, 0.65),
      allDay: false,
      calendar: 'Enrichment Center',
      location: 'Video call',
    },
    {
      id: 'cake',
      title: 'Cake, as promised',
      start: at(now, 1.5),
      end: at(now, 2),
      allDay: false,
      calendar: 'Enrichment Center',
      notes: 'There will be cake.',
    },
    {
      id: 'cube',
      title: 'Companion Cube appreciation hour',
      start: at(now, 4.5),
      end: at(now, 5.5),
      allDay: false,
      calendar: 'Enrichment Center',
      location: 'Relaxation Vault',
      notes: 'Bring your cube. Cubes do not speak, and that is fine.',
    },
    {
      id: 'choir',
      title: 'Turret choir rehearsal',
      start: at(now, 7),
      end: at(now, 8),
      allDay: false,
      calendar: 'Enrichment Center',
    },
  ],
  tomorrow: {
    id: 'tomorrow',
    title: 'Enrichment standup',
    start: at(now, 24.4),
    end: at(now, 24.65),
    allDay: false,
  },
  todos: [
    {
      id: 'turrets',
      title: 'Recalibrate the turrets',
      due: day(now, -1, timeZone),
      overdue: true,
      done: false,
      notes: 'They keep apologizing to test subjects. Tighten the script.',
    },
    {
      id: 'cubes',
      title: 'Restock Weighted Storage Cubes',
      due: day(now, 0, timeZone),
      overdue: false,
      done: false,
    },
    {
      id: 'gel',
      title: 'Mop up repulsion gel',
      due: day(now, 1, timeZone),
      overdue: false,
      done: false,
      repeats: true,
    },
    {
      id: 'potato',
      title: 'Water the potato',
      due: day(now, 2, timeZone),
      overdue: false,
      done: false,
    },
    { id: 'vault', title: 'Tidy the Relaxation Vault', overdue: false, done: true },
  ],
  needs: [
    {
      id: 'TEST-431',
      kind: 'approval',
      title: 'Ship the chamber greeting banner',
      ref: 'TEST-431',
      detail: 'Validate passed',
      actions: [
        { id: 'approve', label: 'Start Publish', primary: true },
        { id: 'snooze', label: 'Snooze' },
      ],
    },
    {
      id: 'choir-question',
      kind: 'question',
      title: 'Remind the turrets about choir?',
      detail: 'Enrichment Center calendar',
      actions: [
        { id: 'reply:0', label: 'Everyone' },
        { id: 'reply:1', label: 'Only turrets' },
      ],
    },
  ],
  needsCount: 2,
  working: [
    {
      id: 'TEST-436',
      title: 'Chamber status board for phones',
      ref: 'TEST-436',
      stage: 'Implement',
      detail: 'running tests',
      running: true,
    },
    { id: 'results', title: 'Summarize this week’s test results', running: true },
    { id: 'briefing', title: 'Morning briefing', running: false, next: at(now, 21.5) },
  ],
});

const entity = (
  fields: Partial<FrameEntity> & Pick<FrameEntity, 'id' | 'kind' | 'name' | 'state'>,
): FrameEntity => ({ sensitive: false, ...fields });

const shotHome = (now: number): FrameHome => ({
  connected: true,
  areas: [
    { id: 'chamber', name: 'Test Chamber', icon: 'flame' },
    { id: 'deck', name: 'Observation Deck', icon: 'eye' },
    { id: 'vault', name: 'Relaxation Vault', icon: 'bed-double' },
    { id: 'lab', name: 'Lab', icon: 'zap' },
  ],
  entities: [
    entity({
      id: 'climate.relaxation_vault',
      kind: 'climate',
      name: 'Relaxation Vault Thermostat',
      area: 'vault',
      state: 'heat',
      current: 69,
      target: 71,
      unit: '°F',
      humidity: 44,
      hvacAction: 'heating',
      hvacModes: ['off', 'heat', 'cool'],
      fanMode: 'auto',
      fanModes: ['on', 'auto'],
    }),
    entity({
      id: 'light.test_chamber',
      kind: 'light',
      name: 'Chamber Lights',
      area: 'chamber',
      state: 'on',
      dimmable: true,
      brightness: 85,
      colorTemp: 5200,
      minColorTemp: 2200,
      maxColorTemp: 6500,
    }),
    entity({
      id: 'light.observation_deck',
      kind: 'light',
      name: 'Observation Deck',
      area: 'deck',
      state: 'on',
      dimmable: true,
      brightness: 40,
      colorTemp: 2700,
      minColorTemp: 2200,
      maxColorTemp: 6500,
    }),
    entity({
      id: 'light.emergency',
      kind: 'light',
      name: 'Emergency Lights',
      area: 'chamber',
      state: 'off',
    }),
    entity({
      id: 'lock.vault_door',
      kind: 'lock',
      name: 'Vault Door',
      area: 'vault',
      state: 'locked',
      sensitive: true,
      battery: 91,
      doorOpen: false,
    }),
    entity({
      id: 'cover.observation_blinds',
      kind: 'cover',
      name: 'Observation Blinds',
      area: 'deck',
      state: 'open',
      deviceClass: 'blind',
      canStop: true,
      position: 60,
      tilt: 40,
    }),
    entity({
      id: 'media.announcer',
      kind: 'media',
      name: 'Announcer',
      area: 'chamber',
      state: 'playing',
      mediaTitle: 'Hold Music, Chamber 19',
      mediaArtist: 'Enrichment Center Radio',
      mediaAlbum: 'Please Stand By',
      mediaDuration: 214,
      mediaPosition: 81,
      mediaPositionAt: new Date(now).toISOString(),
      mediaSource: 'Radio',
      volume: 35,
      muted: false,
      groupMembers: ['media.announcer'],
      mediaControls: ['seek', 'volume'],
    }),
    entity({
      id: 'sensor.chamber_temperature',
      kind: 'sensor',
      name: 'Chamber Temperature',
      shortName: 'Temperature',
      area: 'chamber',
      state: '70.4',
      unit: '°F',
    }),
    entity({
      id: 'sensor.neurotoxin',
      kind: 'sensor',
      name: 'Neurotoxin',
      area: 'lab',
      state: '0',
      unit: 'ppm',
    }),
    entity({
      id: 'fan.chamber_vent',
      kind: 'fan',
      name: 'Chamber Vent',
      area: 'chamber',
      state: 'on',
      percentage: 50,
      speeds: 4,
      oscillating: false,
    }),
    entity({
      id: 'vacuum.cleanup_bot',
      kind: 'vacuum',
      name: 'Cleanup Bot',
      area: 'lab',
      state: 'docked',
      battery: 100,
      fanSpeed: 'balanced',
      fanSpeeds: ['quiet', 'balanced', 'turbo'],
      mapVersion: 'map-1',
      rooms: [
        { id: 'kitchen', name: 'Break Room' },
        { id: 'living', name: 'Test Chamber' },
        { id: 'office', name: 'Lab' },
      ],
      choices: [
        {
          id: 'select.cleanup_bot_mode',
          name: 'Cleaning Mode',
          option: 'vac_and_mop',
          options: ['vacuum', 'vac_and_mop', 'mop'],
        },
      ],
      routines: [
        { id: 'button.cleanup_after_test', name: 'After a Test', icon: 'list-checks' },
        { id: 'button.cleanup_gel', name: 'Gel Spill', icon: 'droplets' },
      ],
    }),
    entity({
      id: 'switch.portal_charger',
      kind: 'switch',
      name: 'Portal Device Charger',
      area: 'lab',
      state: 'on',
      since: at(now, -0.6),
      power: { value: 45, unit: 'W' },
    }),
    entity({
      id: 'binary_sensor.chamber_door',
      kind: 'binary_sensor',
      name: 'Chamber Door',
      area: 'chamber',
      state: 'off',
      deviceClass: 'door',
      since: at(now, -1.2),
    }),
    entity({
      id: 'alarm.turrets',
      kind: 'alarm',
      name: 'Sentry Turrets',
      area: 'lab',
      state: 'armed_home',
      sensitive: true,
      since: at(now, -5),
      armModes: ['home', 'away', 'night'],
      code: 'number',
      codeToArm: false,
    }),
    entity({ id: 'scene.testing', kind: 'scene', name: 'Testing', state: 'scening' }),
    entity({ id: 'scene.after_hours', kind: 'scene', name: 'After Hours', state: 'scening' }),
    entity({
      id: 'person.chell',
      kind: 'person',
      name: 'Chell',
      state: 'home',
      since: at(now, -2.5),
      battery: 82,
    }),
  ],
});

const CAMERA = 'camera.test_chamber_19';

const shotCameras = (now: number): FrameCameras => [
  { id: CAMERA, name: 'Test Chamber 19 Cam', area: 'chamber', motion: at(now, -0.3) },
];

// A day of readings, every half hour: warm by afternoon, cool before dawn, about `base`.
const series = (now: number, base: number, swing: number, unit: string) => ({
  unit,
  points: Array.from({ length: 48 }, (_, index): [number, number] => {
    const time = now - (47 - index) * 30 * MINUTE;
    const hour = new Date(time).getUTCHours();

    const value =
      base + swing * (Math.sin(((hour - 9) / 24) * 2 * Math.PI) + 0.15 * Math.sin(index));

    return [Math.round(time / 1000), Math.round(value * 10) / 10];
  }),
});

const shotHistory = (now: number): FrameHistory => ({
  'sensor.chamber_temperature': series(now, 70, 1.6, '°F'),
  'climate.relaxation_vault': series(now, 69.5, 1.2, '°F'),
});

const SYSTEMS: ServerSample[] = [
  {
    id: 'enrichment',
    name: 'enrichment',
    os: 'Proxmox VE 9.0',
    days: 41,
    cpu: 21,
    memory: [61.2, 96],
    disk: [960, 1900],
    network: [2.4, 0.7],
    temperature: 54,
  },
  {
    id: 'chamber',
    name: 'chamber-19',
    os: 'Ubuntu 24.04.3 LTS',
    days: 12,
    cpu: 38,
    memory: [11.9, 16],
    disk: [182, 254],
    network: [1.6, 1.1],
    containers: 18,
  },
  {
    id: 'turrets',
    name: 'turret-farm',
    os: 'Ubuntu 24.04.3 LTS',
    days: 12,
    cpu: 17,
    memory: [4.1, 8],
    disk: [52, 126],
    network: [0.5, 0.3],
    containers: 9,
  },
];

const BUSY = [
  ['chamber-tests', 'chamber-19', 24],
  ['turret-voices', 'turret-farm', 11],
  ['test-results-db', 'chamber-19', 8],
  ['cube-dispenser', 'turret-farm', 5],
  ['neurotoxin-watch', 'chamber-19', 2],
  ['portal-registry', 'enrichment', 1.4],
  ['beszel-agent', 'chamber-19', 0.3],
] as const;

const shotServers = (now: number): FrameServers => ({
  connected: true,
  systems: SYSTEMS.map((sample, seed) => fixtureServer(now, sample, seed)),
  containers: BUSY.map(([name, system, cpu]) => ({
    name,
    system,
    cpu,
    memory: 384 * MIB,
    recv: 52_000,
    sent: 31_000,
  })),
});

const card = (
  id: string,
  [x, y, w, h]: [number, number, number, number],
  fields: Omit<FrameCard, 'id' | 'x' | 'y' | 'w' | 'h'>,
): FrameCard => ({ id, x, y, w, h, ...fields });

const device = (id: string, entity: string, place: [number, number, number, number]) =>
  card(id, place, { kind: 'entity', entity });

const SERVERS_TAB: FrameScreen = {
  id: 'tab-servers',
  title: 'Servers',
  icon: 'monitor',
  areaChips: false,
  center: true,
  pages: [
    {
      cards: [
        card('enrichment', [0, 1, 5, 4], { kind: 'server', system: 'enrichment' }),
        card('chamber', [5, 1, 5, 4], { kind: 'server', system: 'chamber' }),
        card('turrets', [10, 1, 5, 4], { kind: 'server', system: 'turrets' }),
      ],
    },
  ],
};

const HOME_TAB: FrameScreen = {
  id: 'home',
  title: 'Home',
  icon: 'house',
  areaChips: true,
  center: true,
  // A few cards at the sizes the editor gives them, with room around them; the rest on page 2.
  pages: [
    {
      cards: [
        device('vault-heat', 'climate.relaxation_vault', [0, 1, 6, 4]),
        card('chamber-cam', [6, 1, 6, 4], { kind: 'camera', entity: CAMERA }),
        device('chamber-lights', 'light.test_chamber', [12, 1, 4, 2]),
        device('vault-door', 'lock.vault_door', [12, 3, 4, 2]),
        device('blinds', 'cover.observation_blinds', [0, 5, 6, 2]),
        device('temperature', 'sensor.chamber_temperature', [6, 5, 6, 2]),
        device('deck', 'light.observation_deck', [12, 5, 4, 2]),
      ],
    },
    {
      cards: [
        device('cleanup', 'vacuum.cleanup_bot', [0, 1, 6, 2]),
        device('announcer', 'media.announcer', [6, 1, 6, 3]),
        device('vent', 'fan.chamber_vent', [12, 1, 4, 2]),
        device('charger', 'switch.portal_charger', [0, 3, 6, 2]),
        device('turrets', 'alarm.turrets', [12, 3, 4, 2]),
        device('neurotoxin', 'sensor.neurotoxin', [0, 5, 4, 2]),
        device('door', 'binary_sensor.chamber_door', [4, 5, 4, 2]),
        device('emergency', 'light.emergency', [8, 5, 4, 2]),
        device('chell', 'person.chell', [12, 5, 4, 2]),
        device('testing', 'scene.testing', [0, 7, 4, 2]),
        device('after-hours', 'scene.after_hours', [4, 7, 4, 2]),
      ],
    },
  ],
};

/** The Enrichment Center's screens: Today as a new frame has it, Home, Weather and Servers. */
const shotLayout = (): FrameLayout => {
  const [today, , weather] = DEFAULT_FRAME_LAYOUT.tabs;

  return {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [
      { ...today, icon: 'calendar' },
      HOME_TAB,
      { ...weather, icon: 'cloud-sun' },
      SERVERS_TAB,
    ],
    // The clock low on the left, the weather up on the right and the day's events under it, clear
    // of the candle in the middle, on lightly blurred panels.
    idle: [
      card('clock', [0, 7, 6, 3], { kind: 'clock' }),
      card('weather', [12, 0, 4, 3], { kind: 'weather-now' }),
      card('events', [11, 6, 5, 4], { kind: 'events' }),
    ],
    photoFit: 'fill',
    panelBlur: 12,
  };
};

/** Every section of the Enrichment Center's frame at `now`, by the days in `timeZone`. */
export const shotSections = (now: number, timeZone?: string) => ({
  layout: shotLayout(),
  today: shotToday(now, timeZone),
  home: shotHome(now),
  voice: fixtureVoice('idle', { satellite: 'Observation Deck Voice', at: at(now, -3) }),
  photos: {
    album: 'Enrichment Center',
    seconds: 30,
    order: 'album' as const,
    photos: SHOT_PHOTOS.map((id) => ({ id })),
  },
  night: { start: '22:00', end: '07:00' },
  weather: fixtureWeather(now, '°F', timeZone),
  history: shotHistory(now),
  servers: shotServers(now),
  cameras: shotCameras(now),
});

// The Enrichment Center's made-up signing key, and the next APK it signed.
const SHOT_SIGNER = '1d19d931387c20b5d991dd9a8df20669b8a17f28872719001f143e835838ada1';
const SHOT_BUILD = 20_200;
const SHOT_APP = { versionCode: 20_300, versionName: '2.0.300' };

/**
 * Settings, Frame as the Enrichment Center left it: two frames, its album, a voice satellite, and
 * the next APK, which the wall frame waits to install.
 */
export const shotSettings = (now: number): FrameSettingsView => ({
  devices: [
    {
      id: '0b9e4c1a-7d2f-4e8a-9c31-5a6b7c8d9e01',
      name: 'Wall frame',
      model: 'Aperture Frame 10',
      app: '2.0.200',
      build: SHOT_BUILD,
      signer: SHOT_SIGNER,
      update: { ...SHOT_APP, state: 'waiting', at: at(now, 0) },
      online: true,
      showing: 'home',
      pairedAt: at(now, -24 * 9),
      seenAt: at(now, 0),
    },
    {
      id: '1c8f5d2b-8e3a-4f9b-8d42-6b7c8d9e0f12',
      name: 'Relaxation Vault frame',
      model: 'Aperture Frame 8',
      app: '2.0.200',
      build: SHOT_BUILD,
      signer: SHOT_SIGNER,
      online: false,
      pairedAt: at(now, -24 * 30),
      seenAt: at(now, -14),
    },
  ],
  photoSeconds: 30,
  photoOrder: 'shuffle',
  night: { start: '22:00', end: '07:00' },
  brightness: { day: 80, night: 5 },
  immich: { configured: true, source: { kind: 'album', id: 'enrichment' } },
  voice: [{ name: 'Observation Deck Voice' }],
  lan: true,
  layout: shotLayout(),
  app: {
    ...SHOT_APP,
    size: Math.round(2.1 * MIB),
    sha256: 'b54821d20b07f63690ae77e5b4c04a85a148e708954820fc6f515aac59074bd4',
    signer: SHOT_SIGNER,
    uploadedAt: at(now, -2),
  },
});

export const SHOT_ALBUMS: FrameAlbum[] = [
  { id: 'enrichment', name: 'Enrichment Center', count: 128 },
  { id: 'subjects', name: 'Test subjects of the month', count: 12 },
  { id: 'cubes', name: 'Companion Cubes', count: 41 },
];

/** What Home Assistant offers the Screens editor: every device on the frame and a few more. */
export const shotCatalog = (now: number): FrameEntityCatalog => {
  const home = shotHome(now);

  return {
    connected: true,
    areas: home.areas,
    entities: [
      ...home.entities.map(({ id, kind, name, shortName, area, state, unit }) => ({
        id,
        kind,
        name,
        ...(shortName ? { shortName } : {}),
        ...(area ? { area } : {}),
        state,
        ...(unit ? { unit } : {}),
      })),
      { id: CAMERA, kind: 'camera', name: 'Test Chamber 19 Cam', area: 'chamber' },
      { id: 'light.lab_bench', kind: 'light', name: 'Lab Bench', area: 'lab', state: 'off' },
      {
        id: 'sensor.moon_rock',
        kind: 'sensor',
        name: 'Moon Rock Dust',
        area: 'lab',
        state: '3',
        unit: '%',
      },
    ],
  };
};

// The album: a cake, a test chamber and a Companion Cube. The chamber and the cube are drawn here;
// the cake is a public domain photo, cut to the frame's 1280 by 800 (photos/), with one lit candle
// drawn into it. Each is served as SVG, the photo inside it as data, as the stand-in Visor serves
// every photo.
//
// photos/black-forest-cake.jpg: "Schwarzwalder Kirschtorte" by Pv, public domain.
//   https://commons.wikimedia.org/wiki/File:Schwarzwalder_Kirschtorte.jpg
// The cake, warmed and darkened at the edges, with a striped candle lit in the middle of its ring.
const CANDLE = `<defs><radialGradient id="flame-glow"><stop offset="0" stop-color="#ffd27a" stop-opacity=".55"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient><radialGradient id="edges" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient><linearGradient id="stripes" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="22" spreadMethod="repeat" gradientTransform="rotate(30)"><stop offset=".5" stop-color="#fbfbf7"/><stop offset=".5" stop-color="#e8475f"/></linearGradient></defs><rect width="1280" height="800" fill="#ff9a3c" opacity=".06"/><rect width="1280" height="800" fill="url(#edges)"/><circle cx="640" cy="196" r="120" fill="url(#flame-glow)"/><rect x="630" y="232" width="20" height="150" rx="4" fill="url(#stripes)"/><path d="M640 222V232" stroke="#2a2a2a" stroke-width="3"/><path d="M640 168C652 190 656 206 640 224C624 206 628 190 640 168Z" fill="#ffb648"/><path d="M640 190C646 202 647 212 640 222C633 212 634 202 640 190Z" fill="#fff4c9"/>`;

const cake = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800"><image width="1280" height="800" href="data:image/jpeg;base64,${readFileSync(join(import.meta.dir, 'photos/black-forest-cake.jpg')).toString('base64')}"/>${CANDLE}</svg>`;

// One face of the cube, 200 units square: rounded corner guards, a pink light at each edge's middle
// and a heart in a ring at the center. Each face maps it onto the cube with its own matrix.
const CUBE_FACE = `<symbol id="face" viewBox="0 0 200 200"><rect width="200" height="200" fill="#c9ced4"/><rect x="26" y="26" width="148" height="148" rx="6" fill="#b4bac1"/><g fill="#8a9199"><path d="M0 0H64V22H22V64H0Z"/><path d="M200 0H136V22H178V64H200Z"/><path d="M0 200H64V178H22V136H0Z"/><path d="M200 200H136V178H178V136H200Z"/></g><g fill="#ff9ccf"><rect x="88" y="0" width="24" height="9" rx="3"/><rect x="88" y="191" width="24" height="9" rx="3"/><rect x="0" y="88" width="9" height="24" rx="3"/><rect x="191" y="88" width="9" height="24" rx="3"/></g><circle cx="100" cy="100" r="46" fill="#e9ecef" stroke="#8a9199" stroke-width="8"/><path d="M100 128C80 113 70 103 70 91C70 82 77 75 86 75C92 75 97 78 100 84C103 78 108 75 114 75C123 75 130 82 130 91C130 103 120 113 100 128Z" fill="#f06aa9"/></symbol>`;

const face = (matrix: string, shade: number) =>
  `<g transform="matrix(${matrix})"><use href="#face" width="200" height="200"/><rect width="200" height="200" fill="#000" opacity="${shade}"/></g>`;

/** The cube, about 350 wide and 400 tall, its front corner's foot at (640, 630). */
const CUBE = `${face('0.865,-0.5,0.865,0.5,467,330', 0)}${face('0.865,0.5,0,1,467,330', 0.14)}${face('0.865,-0.5,0,1,640,430', 0.3)}<path d="M467 330L640 230L813 330L640 430Z M640 430V630" fill="none" stroke="#eef1f4" stroke-width="2" opacity=".55"/>`;

const companionCube = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800"><defs><radialGradient id="room" cx=".5" cy=".4" r=".75"><stop offset="0" stop-color="#4a5560"/><stop offset="1" stop-color="#14181d"/></radialGradient><radialGradient id="glow"><stop offset="0" stop-color="#ff9ccf" stop-opacity=".35"/><stop offset="1" stop-color="#ff9ccf" stop-opacity="0"/></radialGradient>${CUBE_FACE}</defs><rect width="1280" height="800" fill="url(#room)"/><rect y="560" width="1280" height="240" fill="#0e1115" opacity=".55"/><ellipse cx="640" cy="640" rx="260" ry="46" fill="#000" opacity=".45"/><circle cx="640" cy="420" r="330" fill="url(#glow)"/><g transform="translate(640 450) scale(1.2) translate(-640 -430)">${CUBE}</g></svg>`;

// A test chamber in one-point perspective: white panels on the walls, gray ones on the floor, light
// strips overhead, the chamber's number on the back wall and the cube on the floor. With portals, a
// blue one on the left wall and an orange one on the right.
const line = (x1: number, y1: number, x2: number, y2: number) =>
  `<path d="M${x1} ${y1}L${x2} ${y2}"/>`;

const WALL_DEPTHS = [0, 125, 210, 268, 308, 340];

const sideWall = (mirror: boolean) => {
  const x = (value: number) => (mirror ? 1280 - value : value);

  const seams = [
    ...WALL_DEPTHS.slice(1, -1).map((at) =>
      line(x(at), (160 * at) / 340, x(at), 800 - (280 * at) / 340),
    ),
    ...[0.25, 0.5, 0.75].map((share) => line(x(0), 800 * share, x(340), 160 + 360 * share)),
  ].join('');

  return `<path d="M${x(0)} 0L${x(340)} 160V520L${x(0)} 800Z" fill="url(#wall)"/><g stroke="#b3bac2" stroke-width="3">${seams}</g>`;
};

const backWall = () => {
  const seams = [
    ...[1, 2, 3, 4, 5].map((index) => line(340 + index * 100, 160, 340 + index * 100, 520)),
    ...[1, 2, 3].map((index) => line(340, 160 + index * 90, 940, 160 + index * 90)),
  ].join('');

  return `<rect x="340" y="160" width="600" height="360" fill="#eef1f3"/><g stroke="#c2c8ce" stroke-width="3">${seams}</g><rect x="352" y="172" width="76" height="66" rx="4" fill="#2b3036"/><text x="390" y="218" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="34" font-weight="700" fill="#f2f4f6">19</text>`;
};

const floor = () => {
  const edge = (y: number) => (340 * (y - 520)) / 280;

  const rays = [-480, -160, 160, 480, 800, 1120, 1440, 1760].map((near, index) =>
    line(340 + index * (600 / 7), 520, near, 800),
  );

  const rows = [545, 585, 645, 735].map((y) => line(340 - edge(y), y, 940 + edge(y), y));

  return `<path d="M340 520H940L1280 800H0Z" fill="url(#floor)"/><g stroke="#7a828b" stroke-width="3">${[...rays, ...rows].join('')}</g>`;
};

const ceiling = () =>
  `<path d="M0 0H1280L940 160H340Z" fill="url(#ceiling)"/><g fill="#f7fafc">${[0.3, 0.5, 0.7]
    .map(
      (share) =>
        `<path d="M${1280 * share - 70} 18H${1280 * share + 70}L${340 + 600 * share + 22} 140H${340 + 600 * share - 22}Z" opacity=".9"/>`,
    )
    .join('')}</g>`;

const portal = (cx: number, color: string, skew: number) =>
  `<g transform="translate(${cx} 430) skewY(${skew})"><ellipse rx="66" ry="162" fill="${color}" opacity=".25"/><ellipse rx="56" ry="150" fill="${color}"/><ellipse rx="40" ry="130" fill="#0b0f14" opacity=".55"/></g>`;

const testChamber = (portals: boolean, cube = { y: 700, scale: 0.42 }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800"><defs><linearGradient id="wall" x2="0" y2="1"><stop offset="0" stop-color="#f4f6f8"/><stop offset="1" stop-color="#d6dbe0"/></linearGradient><linearGradient id="floor" x2="0" y2="1"><stop offset="0" stop-color="#a7aeb6"/><stop offset="1" stop-color="#6c747d"/></linearGradient><linearGradient id="ceiling" x2="0" y2="1"><stop offset="0" stop-color="#3a4047"/><stop offset="1" stop-color="#5a6169"/></linearGradient><radialGradient id="light" cx=".5" cy=".35" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></radialGradient>${CUBE_FACE}</defs>${ceiling()}${backWall()}${floor()}${sideWall(false)}${sideWall(true)}${portals ? `${portal(165, '#2f9bff', 25)}${portal(1115, '#ff8a1f', -25)}` : ''}<ellipse cx="640" cy="${cube.y}" rx="${360 * cube.scale}" ry="${62 * cube.scale}" fill="#000" opacity=".3"/><g transform="translate(640 ${cube.y}) scale(${cube.scale}) translate(-640 -630)">${CUBE}</g><rect width="1280" height="800" fill="url(#light)"/></svg>`;

/** The album, in its order, opening on the cake. */
const SHOT_PHOTOS = ['cake', 'test-chamber', 'companion-cube'];

const ALBUM: Record<string, () => string> = {
  cake,
  'test-chamber': () => testChamber(true),
  'companion-cube': () => companionCube,
  // Not in the album: what Test Chamber 19's camera sees, the cube close enough to make out.
  'chamber-cam': () => testChamber(false, { y: 600, scale: 0.6 }),
};

/** One of the album's photos as SVG, by its id; the test chamber for any other. */
export const shotPhoto = (id: string) => (ALBUM[id] ?? (() => testChamber(true)))();
