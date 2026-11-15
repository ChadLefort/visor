import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

import { FramePhotoChoicesSchema } from '@visor/shared/frame';

import { fixtureSheetEntities, fixtureTheme } from '../../src/testing/sections.fixture';
import { FIXTURE_CODE, type FrameServer, startFrameServer } from '../../src/testing/server.fixture';

/**
 * The fake Visor the native app's instrumented tests run against, on the Mac that runs the
 * emulator, reached from it through `adb reverse`. It wraps the web frame's own stand-in Visor
 * (`src/testing/server.fixture.ts`), so both clients meet the same fake routes, and adds what a
 * native client needs: photos as PNG (Android decodes no SVG) and a weather section. A second port
 * lets a test change sections, fail a route or drop the stream. Nothing reaches a real Visor,
 * Home Assistant or Immich.
 *
 *   bun tools/fake-visor.fixture.ts [frame port, 5180] [control port, 5181]
 */
const framePort = Number(process.argv[2] ?? 5180);
const controlPort = Number(process.argv[3] ?? 5181);
const dist = resolve(import.meta.dir, '../../dist');

const HOUR = 3_600_000;

/** A forecast around `now`, as the brief's `FrameForecastSchema` has it. */
const fixtureForecast = (now = Date.now()) => {
  const hour = Math.floor(now / HOUR) * HOUR;
  const rain = [10, 10, 5, 5, 0, 0, 10, 20, 40, 60, 40, 20];
  const temperatures = [48, 48, 50, 51, 53, 54, 54, 53, 52, 50, 47, 45];

  const day = (offset: number) => {
    const date = new Date(now + offset * 24 * HOUR);

    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part, index) => String(part).padStart(index ? 2 : 4, '0'))
      .join('-');
  };

  return {
    now: {
      temperature: 48,
      unit: '°F',
      condition: 'partlycloudy',
      high: 54,
      low: 39,
      apparent: 44,
      humidity: 62,
      windSpeed: 8,
      windBearing: 315,
      windUnit: 'mph',
      uv: 2,
      dewPoint: 36,
      pressure: 30.1,
      pressureUnit: 'inHg',
      visibility: 10,
      visibilityUnit: 'mi',
      cloudCoverage: 45,
    },
    hourly: temperatures.map((temperature, index) => ({
      at: new Date(hour + index * HOUR).toISOString(),
      temperature,
      condition: (rain[index] ?? 0) >= 50 ? 'rainy' : index < 2 ? 'partlycloudy' : 'sunny',
      precipitation: rain[index],
      windSpeed: 8 + (index % 5),
    })),
    daily: [
      [54, 39, 'partlycloudy', 60],
      [58, 41, 'sunny', 0],
      [61, 44, 'sunny', 0],
      [57, 46, 'cloudy', 20],
      [52, 43, 'rainy', 70],
      [49, 38, 'rainy', 40],
      [47, 35, 'sunny', 0],
    ].map(([high, low, condition, precipitation], index) => ({
      date: day(index),
      high,
      low,
      condition,
      precipitation,
    })),
    sunrise: new Date(hour + 23 * HOUR).toISOString(),
    sunset: new Date(hour + 9 * HOUR).toISOString(),
  };
};

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;

  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;

  return c >>> 0;
});

const crc32 = (bytes: Uint8Array) => {
  let c = 0xffffffff;

  for (const byte of bytes) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);

  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type: string, data: Uint8Array) => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);

  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));

  return out;
};

/**
 * A PNG in two bands of an id's colors: a photo the frame decodes like a JPEG. Visor fits photos
 * inside 1280 by 800, so a landscape one is 1280 by 800, an id starting `portrait-` 533 by 800 and
 * one starting `square-` 800 by 800. One starting `face-` is square with a white disc, the "face",
 * centred at 0.5 across and 0.7 down, for a `focus` of `[0.5, 0.7]`.
 */
const photo = (id: string) => {
  const hue = [...id].reduce((sum, char) => sum + char.charCodeAt(0) * 37, 0);
  const top = [hue % 200, (hue * 3) % 160, (hue * 7) % 220];
  const bottom = top.map((value) => Math.floor(value / 2));
  const face = id.startsWith('face-');
  const width = id.startsWith('portrait-') ? 533 : id.startsWith('square-') || face ? 800 : 1280;
  const height = 800;
  const raw = new Uint8Array((width * 3 + 1) * height);

  for (let y = 0; y < height; y++) {
    const color = y < height * 0.6 ? top : bottom;
    const row = y * (width * 3 + 1);

    for (let x = 0; x < width; x++) {
      const inFace = face && (x - width * 0.5) ** 2 + (y - height * 0.7) ** 2 < 90 ** 2;

      raw.set(inFace ? [255, 255, 255] : color, row + 1 + x * 3);
    }
  }

  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);

  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array()),
  ]);
};

const photos = new Map<string, Buffer>();

type Entity = { id: string; [field: string]: unknown };

/**
 * The owner's real Home Assistant, as their frame shows it: the thermostat idle in cool mode with
 * its fan modes and Honeywell presets, the office lights at 28%, Pig's Desk (a template cover
 * that can stop, by its real id, beside the fixture's desk that the default Home pins), the
 * office's temperature and humidity sensor, and Doretta, their Roborock, with its routines,
 * cleaning settings and rooms, and the smaller kinds with sheets. What the web frame's fixture already has (by id, or by
 * name) is kept and only brought in line.
 */
const ownerHome = (home: { areas: { id: string; name: string }[]; entities: Entity[] }) => {
  const areas = [
    { id: 'home', name: 'Home' },
    { id: 'office', name: 'Office' },
    { id: 'pantry', name: 'Pantry' },
  ].filter((area) => !home.areas.some((known) => known.id === area.id));

  const added: Entity[] = [
    {
      id: 'light.office_lights_template',
      kind: 'light',
      name: 'Office lights',
      area: 'office',
      state: 'on',
      brightness: 28,
      sensitive: false,
    },
    {
      id: 'cover.pigs_desk_custom',
      kind: 'cover',
      name: "Pig's Desk",
      area: 'office',
      state: 'closed',
      sensitive: false,
      canStop: true,
    },
    {
      id: 'sensor.office_temp_sensor_temperature',
      kind: 'sensor',
      name: 'Office Temp Sensor Temperature',
      area: 'office',
      state: '72.5',
      unit: '°F',
      sensitive: false,
    },
    {
      id: 'sensor.office_temp_sensor_humidity',
      kind: 'sensor',
      name: 'Office Temp Sensor Humidity',
      area: 'office',
      state: '48.2',
      unit: '%',
      sensitive: false,
    },
    {
      id: 'vacuum.roborock_qrevo_edge_series',
      kind: 'vacuum',
      name: 'Doretta',
      area: 'pantry',
      state: 'docked',
      sensitive: false,
      battery: 100,
      fanSpeed: 'balanced',
      fanSpeeds: ['quiet', 'balanced', 'turbo', 'max', 'max_plus', 'off', 'smart_mode', 'custom'],
      // The stand-in serves the web fixture's made-up home as every vacuum's map.
      mapVersion: 'map-1',
      rooms: [
        { id: 'bathroom', name: 'Bathroom' },
        { id: 'front_door', name: 'Foyer' },
        { id: 'kitchen', name: 'Kitchen' },
        { id: 'laundry_room', name: 'Laundry Room' },
        { id: 'living_room', name: 'Living Room' },
        { id: 'office', name: 'Office' },
        { id: 'pantry', name: 'Pantry' },
      ],
      routines: [
        { id: 'button.doretta_after_meals', name: 'After Meals', icon: 'utensils' },
        { id: 'button.doretta_poopy_scoopy', name: 'Poopy Scoopy', icon: 'cat' },
      ],
      choices: [
        {
          id: 'select.pantry_doretta_cleaning_mode',
          name: 'Cleaning mode',
          option: 'vac_and_mop',
          options: ['vacuum', 'vac_and_mop', 'mop', 'custom', 'smart_mode'],
        },
        {
          id: 'select.roborock_qrevo_edge_series_mop_mode',
          name: 'Mop mode',
          option: 'standard',
          options: ['standard', 'deep', 'deep_plus', 'fast', 'smart_mode', 'custom'],
        },
      ],
    },
    // The smaller kinds with sheets: a switch with its power, a door, a scene, an alarm, a person.
    ...fixtureSheetEntities(),
  ].filter(
    (entity) =>
      !home.entities.some(
        (known) =>
          known.id === entity.id ||
          // The owner's desk by its real id too: the fixture's, which the default Home pins, stays.
          (known.name === entity.name && entity.id !== 'cover.pigs_desk_custom'),
      ),
  );

  return {
    ...home,
    areas: [...home.areas, ...areas],
    entities: [
      ...home.entities.map((entity) =>
        entity.id === 'climate.thermostat'
          ? {
              ...entity,
              // The owner's thermostat is in their Home area.
              area: 'home',
              state: 'cool',
              hvacAction: 'idle',
              current: 72,
              target: 71,
              humidity: 45,
              hvacModes: ['off', 'heat', 'cool'],
              fanMode: 'auto',
              fanModes: ['on', 'auto', 'diffuse'],
              preset: 'NoHold',
              presets: ['NoHold', 'HoldUntil', 'PermanentHold', 'TemporaryHold', 'VacationHold'],
            }
          : entity,
      ),
      ...added,
    ],
  };
};

let pairs = 0;
let inner: FrameServer = startFrameServer({ dist, paired: false });

const seed = () => {
  inner.push('weather', fixtureForecast());
  inner.push('home', ownerHome(inner.section('home') as Parameters<typeof ownerHome>[0]));

  // The owner's doorbell, as Home Assistant names it.
  inner.push('cameras', [
    { id: 'camera.front_door_doorbell', name: 'Front Door Doorbell', area: 'home' },
  ]);

  // The office sensor's day, as the living room's.
  const history = inner.section('history') as Record<string, unknown> | undefined;

  if (history)
    inner.push('history', {
      ...history,
      'sensor.office_temp_sensor_temperature': history['sensor.living_temperature'],
      'sensor.office_temp_sensor_humidity': history['sensor.living_humidity'],
    });
};

/** The owner's Home tab on their frame, which the frame's tests measure. */
const ownerLayout = (scale = 'standard', h = 2) => ({
  scale,
  photoFit: 'fit',
  tabs: [
    {
      id: 'home',
      title: 'Home',
      areaChips: true,
      pages: [
        {
          cards: [
            {
              id: 'thermostat',
              kind: 'entity',
              entity: 'climate.thermostat',
              x: 0,
              y: 1,
              w: 6,
              h: 9,
            },
            {
              id: 'lights',
              kind: 'entity',
              entity: 'light.office_lights_template',
              x: 6,
              y: 1,
              w: 5,
              h,
            },
            { id: 'desk', kind: 'entity', entity: 'cover.pigs_desk_custom', x: 11, y: 1, w: 5, h },
            {
              id: 'camera',
              kind: 'camera',
              entity: 'camera.front_door_doorbell',
              x: 6,
              y: 1 + h,
              w: 5,
              h: 9 - h,
            },
            {
              id: 'temperature',
              kind: 'entity',
              entity: 'sensor.office_temp_sensor_temperature',
              x: 11,
              y: 1 + h,
              w: 5,
              h,
            },
            {
              id: 'humidity',
              kind: 'entity',
              entity: 'sensor.office_temp_sensor_humidity',
              x: 11,
              y: 1 + h * 2,
              w: 5,
              h,
            },
          ],
        },
      ],
    },
  ],
});

const reset = () => {
  inner.stop();
  inner = startFrameServer({ dist, paired: false });
  pairs = 0;
  seed();
};

seed();

/** The app version the frame last sent in `x-visor-frame-app`, and its build and signer. */
let app: string | null = null;
let build: string | null = null;
let signer: string | null = null;

/**
 * The APK the fake Visor offers at the update route, if any: one of Visor's own test APKs
 * (`apps/app/src/server/frame/apk-fixtures`), or `self`, the debug build of this app under test.
 */
let apk: Uint8Array | null = null;

const ANDROID = join(import.meta.dir, '..');

const apkFile = async (name: string) => {
  // A build tools/update-test.sh made, by its path under this app's build folder.
  if (name.startsWith('build/') && name.endsWith('.apk') && !name.includes('..'))
    return new Uint8Array(await Bun.file(join(ANDROID, name)).arrayBuffer());

  if (name === 'self') {
    const folder = join(ANDROID, 'build/outputs/apk/debug');
    const [file] = [...new Bun.Glob('*-debug.apk').scanSync(folder)];

    if (!file) throw new Error(`No debug APK in ${folder}`);

    return new Uint8Array(await Bun.file(join(folder, file)).arrayBuffer());
  }

  if (name !== 'frame' && name !== 'other') throw new Error(`No test APK called ${name}`);

  return new Uint8Array(
    await Bun.file(
      join(ANDROID, `../../app/src/server/frame/apk-fixtures/${name}.apk`),
    ).arrayBuffer(),
  );
};

const proxy = async (request: Request) => {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);

  headers.delete('host');

  // Visor's LAN sharing refuses a write that doesn't say where it comes from.
  if (request.method !== 'GET' && request.headers.get('origin') !== url.origin)
    return Response.json({ error: 'Cross-origin request refused' }, { status: 403 });

  if (url.pathname === '/api/frame/pair') pairs++;

  app = request.headers.get('x-visor-frame-app') ?? app;
  build = request.headers.get('x-visor-frame-build') ?? build;
  signer = request.headers.get('x-visor-frame-signer') ?? signer;

  // Visor's download answers only the frame's own cookie, which the inner server set when it paired.
  if (url.pathname === '/api/frame/update/apk') {
    if (!request.headers.get('cookie')?.includes('visor_frame='))
      return Response.json({ error: 'Pair this frame' }, { status: 401 });

    if (!apk) return Response.json({ error: 'Visor holds no frame app.' }, { status: 404 });

    return new Response(apk, {
      headers: {
        'content-type': 'application/vnd.android.package-archive',
        'cache-control': 'no-store',
      },
    });
  }

  const body = request.method === 'GET' ? undefined : await request.arrayBuffer();

  const answer = await fetch(`${inner.origin}${url.pathname}${url.search}`, {
    method: request.method,
    headers,
    body,
    signal: request.signal,
    redirect: 'manual',
  });

  // A photo, or a speaker's artwork as a square one: Android decodes no SVG.
  const art = url.pathname.startsWith('/api/frame/home/media-art/');

  if ((url.pathname.startsWith('/api/frame/photos/') || art) && answer.ok) {
    await answer.body?.cancel();

    const id = art
      ? `square-${url.pathname.slice('/api/frame/home/media-art/'.length)}`
      : decodeURIComponent(url.pathname.slice('/api/frame/photos/'.length));

    const png = photos.get(id) ?? photo(id);

    photos.set(id, png);

    return new Response(new Uint8Array(png), {
      headers: {
        'content-type': 'image/png',
        'cache-control': 'public, max-age=31536000, immutable',
      },
    });
  }

  return new Response(answer.body, { status: answer.status, headers: answer.headers });
};

const frame = Bun.serve({ hostname: '127.0.0.1', port: framePort, idleTimeout: 0, fetch: proxy });

type Control = {
  name?: string;
  data?: unknown;
  route?: string;
  on?: boolean;
  ms?: number;
  theme?: string;
  camera?: string;
  scale?: string;
  h?: number;
  /** For `/update`: which APK, and what to announce, each worked out from the file unless given. */
  file?: string;
  versionCode?: number;
  versionName?: string;
  sha256?: string;
  reinstall?: boolean;
};

/** Holds the APK and sends the open streams Visor's update event for it. */
const offer = async (body: Control) => {
  apk = await apkFile(body.file ?? 'self');

  inner.send('update', {
    versionCode: body.versionCode ?? 1,
    versionName: body.versionName ?? 'dev',
    size: apk.byteLength,
    sha256: body.sha256 ?? new Bun.CryptoHasher('sha256').update(apk).digest('hex'),
    reinstall: body.reinstall ?? false,
  });
};

const control = Bun.serve({
  hostname: '127.0.0.1',
  port: controlPort,
  fetch: async (request) => {
    const path = new URL(request.url).pathname;

    const body = (
      request.method === 'POST' ? await request.json().catch(() => ({})) : {}
    ) as Control;

    switch (path) {
      case '/push':
        if (body.name) inner.push(body.name, body.data);

        break;
      case '/owner-layout':
        inner.push('layout', ownerLayout(body.scale, body.h));
        break;
      case '/theme':
        inner.push('theme', fixtureTheme((body.theme ?? 'one-dark') as 'one-dark'));
        break;
      case '/fail':
        if (body.route) inner.failNext(body.route);

        break;
      case '/drop':
        inner.dropStreams();
        break;
      case '/refuse':
        inner.refuseStreams(body.on === true);
        break;
      case '/delay':
        inner.delay(body.ms ?? 0);
        break;
      case '/unpair':
        inner.unpair();
        break;
      case '/photo-choices':
        inner.setPhotoChoices(FramePhotoChoicesSchema.parse(body.data));
        break;
      case '/ring':
        if (body.camera) inner.ring(body.camera);

        break;
      case '/update':
        await offer(body);
        break;
      case '/reset':
        apk = null;
        reset();
        break;
      case '/calls':
        return Response.json(inner.calls);
      case '/pairs':
        return Response.json({ pairs });
      case '/app':
        return Response.json({ app, build, signer });
      case '/streams':
        return Response.json({ open: inner.openStreams() });
      case '/camera-sessions':
        return Response.json(inner.cameraSessions);
      default:
        if (path.startsWith('/section/'))
          return Response.json(inner.section(path.slice('/section/'.length)) ?? null);

        return new Response('Not found', { status: 404 });
    }

    return Response.json({ ok: true });
  },
});

console.log(
  `Fake Visor on http://127.0.0.1:${frame.port} (pairing code ${FIXTURE_CODE}), control on ${control.port}, page from ${join(dist, 'index.html')}`,
);

const stop = () => {
  inner.stop();
  frame.stop(true);
  control.stop(true);
  process.exit(0);
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
