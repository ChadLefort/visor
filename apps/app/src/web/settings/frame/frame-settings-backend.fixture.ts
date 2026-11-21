import {
  DEFAULT_FRAME_LAYOUT,
  type FrameEntityCatalog,
  type FrameForecast,
  type FrameHome,
  FrameLayoutSchema,
  type FramePhotos,
  FrameRenameSchema,
  FrameSettingsUpdateSchema,
  type FrameSettingsView,
  type FrameToday,
} from '@visor/shared/frame';
import type { FrameServers } from '@visor/shared/frame-servers';
import { type FrameApp, FrameUpdateSendSchema } from '@visor/shared/frame-update';
import * as z from 'zod/mini';

const layout = z.parse(FrameLayoutSchema, DEFAULT_FRAME_LAYOUT);

const card = (id: string, entity: string, x: number, y: number, w: number, h: number) => ({
  id,
  kind: 'entity' as const,
  entity,
  x,
  y,
  w,
  h,
});

/** Settings, Frame as the owner left it: one paired frame, and a Home tab of three devices. */
export const frameView: FrameSettingsView = {
  devices: [
    {
      id: '6a1f4c2e-8f0b-4c55-9a51-0d6f1a2b3c4d',
      name: 'Wall frame',
      model: 'YHK AEEZO',
      app: '2.0.2',
      online: true,
      showing: 'idle',
      pairedAt: '2026-11-11T18:00:00.000Z',
      seenAt: '2026-11-12T08:00:00.000Z',
    },
  ],
  photoSeconds: 30,
  photoOrder: 'album',
  night: { start: '22:00', end: '07:00' },
  brightness: { night: 5 },
  immich: { configured: true, source: { kind: 'album', id: 'album-1' }, facesRefused: true },
  voice: [{ name: 'Office Voice PE' }],
  lan: true,
  layout: {
    ...layout,
    tabs: layout.tabs.map((tab) =>
      tab.id === 'home'
        ? {
            ...tab,
            pages: [
              {
                cards: [
                  card('thermostat', 'climate.thermostat', 0, 1, 6, 7),
                  card('lights', 'light.office_lights_group', 12, 1, 4, 3),
                  card('desk', 'cover.study_desk_custom', 6, 5, 4, 2),
                ],
              },
            ],
          }
        : tab,
    ),
  },
};

const frameCatalog: FrameEntityCatalog = {
  connected: true,
  areas: [
    { id: 'home', name: 'Home' },
    { id: 'office', name: 'Office', icon: 'monitor' },
  ],
  entities: [
    { id: 'climate.thermostat', kind: 'climate', name: 'Thermostat', area: 'home', state: 'cool' },
    {
      id: 'sensor.office_temperature',
      kind: 'sensor',
      name: 'Office Temperature',
      shortName: 'Temperature',
      area: 'office',
      state: '71.42',
      unit: '°F',
    },
    {
      id: 'sensor.office_humidity',
      kind: 'sensor',
      name: 'Office Humidity',
      shortName: 'Humidity',
      area: 'office',
      state: '50.9',
      unit: '%',
    },
    {
      id: 'light.office_lights_group',
      kind: 'light',
      name: 'Office lights',
      area: 'office',
      state: 'on',
    },
    {
      id: 'cover.study_desk_custom',
      kind: 'cover',
      name: 'Study desk',
      area: 'office',
      state: 'closed',
    },
    { id: 'light.porch', kind: 'light', name: 'Porch', area: 'home', state: 'off' },
    { id: 'vacuum.scooter', kind: 'vacuum', name: 'Scooter', area: 'home', state: 'docked' },
    {
      id: 'sensor.outside',
      kind: 'sensor',
      name: 'Outside Sensor Temperature',
      shortName: 'Temperature',
      state: '41',
      unit: '°F',
    },
    {
      id: 'camera.front_gate_doorbell',
      kind: 'camera',
      name: 'Front door',
      area: 'home',
      state: 'idle',
    },
  ],
};

const today: FrameToday = {
  events: [
    { id: 'standup', title: 'Standup', start: '2026-11-12T15:00:00.000Z', allDay: false },
    { id: 'dentist', title: 'Dentist', start: '2026-11-12T20:30:00.000Z', allDay: false },
  ],
  todos: [
    {
      id: 'filters',
      title: 'Change the furnace filter',
      overdue: true,
      done: false,
      due: '2026-11-10',
    },
    { id: 'plants', title: 'Water the plants', overdue: false, done: false },
  ],
  needs: [
    {
      id: 'need-1',
      kind: 'approval',
      title: 'Ship the frame layout page',
      ref: 'PROJ-1042',
      actions: [{ id: 'approve', label: 'Start', primary: true }],
    },
  ],
  needsCount: 1,
  working: [{ id: 'work-1', title: 'Layout editor', stage: 'Review', running: true }],
};

const home: FrameHome = {
  connected: true,
  areas: frameCatalog.areas,
  entities: [
    {
      id: 'climate.thermostat',
      kind: 'climate',
      name: 'Thermostat',
      state: 'cool',
      sensitive: false,
      current: 73,
      target: 70,
      hvacAction: 'cooling',
    },
    {
      id: 'light.office_lights_group',
      kind: 'light',
      name: 'Office lights',
      state: 'on',
      sensitive: false,
      dimmable: true,
      brightness: 64,
    },
    {
      id: 'cover.study_desk_custom',
      kind: 'cover',
      name: 'Study desk',
      state: 'closed',
      sensitive: false,
      canStop: true,
    },
    {
      id: 'vacuum.scooter',
      kind: 'vacuum',
      name: 'Scooter',
      state: 'docked',
      sensitive: false,
      routines: [
        { id: 'button.scooter_after_lunch', name: 'After Lunch' },
        { id: 'button.scooter_feeding_area', name: 'Feeding Area' },
      ],
    },
  ],
};

const weather: FrameForecast = {
  now: { temperature: 52, unit: '°F', condition: 'partlycloudy', high: 58, low: 41 },
  hourly: [50, 52, 55, 57, 58, 56, 53, 50].map((temperature, hour) => ({
    at: `2026-11-12T${String(14 + hour).padStart(2, '0')}:00:00.000Z`,
    temperature,
    condition: 'cloudy',
  })),
  daily: [{ date: '2026-11-12', high: 58, low: 41, condition: 'partlycloudy' }],
};

const photos: FramePhotos = {
  seconds: 30,
  order: 'album',
  photos: Array.from({ length: 16 }, (_, index) => ({ id: `photo-${index + 1}` })),
};

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

// A landscape drawn for the idle screen, standing in for a photo from the album.
const PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#e9a86b"/><stop offset="0.55" stop-color="#7c6f9b"/><stop offset="1" stop-color="#27304a"/>
</linearGradient></defs>
<rect width="1280" height="800" fill="url(#sky)"/>
<path d="M0 560 L240 420 L420 520 L660 360 L900 500 L1100 400 L1280 480 L1280 800 L0 800 Z" fill="#1d2436"/>
</svg>`;

/** The frame's API for Settings and the layout page; saved settings land in `saved`. */
/**
 * A full Home: room chips on, the thermostat 6 by 9, the light, cover, temperature and
 * humidity at 5 by 2, and the camera 5 by 7.
 */
export const fullHomeView: FrameSettingsView = {
  ...frameView,
  layout: {
    ...frameView.layout,
    tabs: frameView.layout.tabs.map((tab) =>
      tab.id === 'home'
        ? {
            ...tab,
            areaChips: true,
            pages: [
              {
                cards: [
                  card('thermostat', 'climate.thermostat', 0, 1, 6, 9),
                  card('lights', 'light.office_lights_group', 6, 1, 5, 2),
                  card('desk', 'cover.study_desk_custom', 6, 3, 5, 2),
                  card('temperature', 'sensor.office_temperature', 6, 5, 5, 2),
                  card('humidity', 'sensor.office_humidity', 6, 7, 5, 2),
                  { ...card('door', 'camera.front_gate_doorbell', 11, 1, 5, 7), kind: 'camera' },
                ],
              },
            ],
          }
        : tab,
    ),
  },
};

const GIB = 1024 ** 3;
const EMPTY_HOUR = { at: [], cpu: [], memory: [], recv: [], sent: [], read: [], write: [] };

const system = (id: string, name: string, cpu: number, memory: number, disk: number) => ({
  id,
  name,
  status: 'up' as const,
  cpu,
  memoryPercent: memory,
  memory: { used: (memory / 100) * 16 * GIB, total: 16 * GIB },
  diskPercent: disk,
  updatedAt: '2026-11-13T15:00:00.000Z',
  history: EMPTY_HOUR,
});

// Beszel's systems as the frame's stream sends them.
const servers: FrameServers = {
  connected: true,
  systems: [system('glados', 'GLaDOS', 18, 61, 47), system('atlas', 'atlas', 34, 72, 81)],
  containers: [
    { name: 'immich-machine-learning', system: 'atlas', cpu: 22, memory: 0, recv: 0, sent: 0 },
  ],
};

/**
 * What the fake backend refuses, which a test changes as it goes: `saves` answers every save,
 * rename, revoke and setup with that error.
 */
/** A signing certificate's SHA-256, the frame's and the APK's alike unless a test says otherwise. */
const frameSigner = '430f70e2730376c12640cc5db50c0e199fde7f728f9a35214f17b0a8d722050b';

/** The frame app's APK the fake Visor holds once one is uploaded: newer than the frame's build. */
export const frameApp: FrameApp = {
  versionCode: 20_100,
  versionName: '2.1.0',
  size: 2_301_440,
  sha256: '9f2c'.repeat(16),
  signer: frameSigner,
  uploadedAt: '2026-11-13T17:30:00.000Z',
};

/** Settings, Frame with an APK held and the frame saying its build: ready to update. */
export const frameUpdatable: FrameSettingsView = {
  ...frameView,
  app: frameApp,
  devices: frameView.devices.map((device) => ({
    ...device,
    build: 20_002,
    signer: frameSigner,
    trust: 'certificate' as const,
  })),
};

export type FrameRefusals = { saves?: string };

/** A setup code the fake backend makes, good for an hour from the test's start. */
export const frameSetup = {
  setup: 'eyJ2IjoxfQ',
  expiresAt: Date.now() + 60 * 60 * 1000,
  command: 'adb shell am start -d visor-frame://setup/eyJ2IjoxfQ',
  ca: `9a5083f2${'0'.repeat(52)}59fb`,
};

export const frameBackend = (saved: unknown[], start = frameView, refusals: FrameRefusals = {}) => {
  let view = start;

  return (request: Request) =>
    answer(request, saved, refusals, view, (next) => {
      view = next;
    });
};

const refused = (error: string) => Response.json({ error }, { status: 422 });

const devicePath = /\/frame-settings\/devices\/([^/]+)$/;

const answer = (
  request: Request,
  saved: unknown[],
  refusals: FrameRefusals,
  view: FrameSettingsView,
  keep: (view: FrameSettingsView) => void,
) => {
  const path = new URL(request.url).pathname;
  const device = devicePath.exec(path)?.[1];
  const changing = request.method !== 'GET';

  if (path.endsWith('/frame-settings/entities')) return Response.json(frameCatalog);

  if (path.endsWith('/frame-settings/albums'))
    return Response.json({ albums: [{ id: 'album-1', name: 'Family', count: 214 }] });

  if (changing && refusals.saves && path.includes('/frame-settings'))
    return refused(refusals.saves);

  if (path.endsWith('/frame-settings/setup')) return Response.json(frameSetup);

  if (path.endsWith('/frame-settings') && request.method === 'POST')
    return request.json().then((body: unknown) => {
      const { source, ...update } = z.parse(FrameSettingsUpdateSchema, body);
      const { source: _source, ...immich } = view.immich;

      const next = {
        ...view,
        ...update,
        immich: source === undefined ? view.immich : { ...immich, ...(source ? { source } : {}) },
      };

      saved.push(body);
      keep(next);

      return Response.json(next);
    });

  if (path.endsWith('/frame-settings/app') && request.method === 'POST')
    return request.arrayBuffer().then((body) => {
      saved.push({ uploaded: body.byteLength });

      // A ZIP starts with PK; anything else is refused as Visor refuses it.
      if (new TextDecoder().decode(body.slice(0, 2)) !== 'PK')
        return Response.json(
          { error: 'That file isn’t an APK: it isn’t a ZIP archive.' },
          { status: 400 },
        );

      const next = { ...view, app: { ...frameApp, size: body.byteLength } };

      keep(next);

      return Response.json(next);
    });

  const updating = /\/frame-settings\/devices\/([^/]+)\/update$/.exec(path)?.[1];

  if (updating && request.method === 'POST')
    return request.json().then((body: unknown) => {
      const { reinstall } = z.parse(FrameUpdateSendSchema, body);
      const app = view.app ?? frameApp;

      saved.push({ update: updating, ...(reinstall ? { reinstall } : {}) });

      const next = {
        ...view,
        devices: view.devices.map((item) =>
          item.id === updating
            ? {
                ...item,
                update: {
                  versionCode: app.versionCode,
                  versionName: app.versionName,
                  state: 'sent' as const,
                  at: '2026-11-13T17:31:00.000Z',
                },
              }
            : item,
        ),
      };

      keep(next);

      return Response.json(next);
    });

  if (path.endsWith('/frame-settings')) return Response.json(view);

  if (device && request.method === 'DELETE') {
    saved.push({ revoked: device });
    keep({ ...view, devices: view.devices.filter((item) => item.id !== device) });

    return Response.json({ ok: true });
  }

  if (device && request.method === 'POST')
    return request.json().then((body: unknown) => {
      saved.push(body);

      return Response.json({ ...frameView.devices[0], ...z.parse(FrameRenameSchema, body) });
    });

  if (path.endsWith('/frame/stream'))
    return new Response(
      [
        event('today', today),
        event('home', home),
        event('weather', weather),
        event('photos', photos),
        event('servers', servers),
      ].join(''),
      { headers: { 'content-type': 'text/event-stream' } },
    );

  if (/\/frame\/photos\/photo-\d+$/.test(path))
    return new Response(PHOTO, { headers: { 'content-type': 'image/svg+xml' } });

  // Settings' own requests go on to its fixture backend.
  return undefined;
};
