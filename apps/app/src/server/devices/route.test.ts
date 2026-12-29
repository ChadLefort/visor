import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { eventually } from '@visor/testing/eventually.fixture';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createApiHandler } from '~/server/api/api';
import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { openApplication } from '~/server/runtime/application';
import { createFixtureModels } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import type { DeviceRunner } from './catalog';
import { createDeviceRoutes } from './route';
import { createDevices } from './service';
import type { Devices } from './service';

const fixture = new URL('./hub.fixture.ts', import.meta.url).pathname;
const UDID = 'BCAC5D25-7505-4FF5-8D43-2140A6930BB3';

const simctl = (state: string) =>
  JSON.stringify({
    devices: {
      'com.apple.CoreSimulator.SimRuntime.iOS-27-0': [
        { udid: UDID, name: 'Visor iPhone 17', state, isAvailable: true },
      ],
    },
  });

const opened: Devices[] = [];
const directories: string[] = [];
const cleanups: (() => Promise<void>)[] = [];

const ANDROID_TOOLS: Record<string, string> = {
  '-list-avds': 'Pixel_9\nPixel_Tablet\n',
  devices: 'List of devices attached\nemulator-5554\tdevice\n',
  '-s emulator-5554 emu avd name': 'Pixel_9\nOK\n',
};

type Mount = {
  platform?: 'ios' | 'android';
  state?: string;
  holdStart?: boolean;
  hubIdleStop?: number;
};

const mount = async ({
  platform = 'ios',
  state = 'Booted',
  holdStart = false,
  hubIdleStop,
}: Mount = {}) => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-devices-'));
  const record = join(directory, 'hub.json');

  directories.push(directory);

  const commands: string[][] = [];

  const run: DeviceRunner = async (command) => {
    commands.push(command);

    const android = ANDROID_TOOLS[command.slice(1).join(' ')];

    return {
      ok: true,
      stdout: new TextEncoder().encode(android ?? (command.includes('list') ? simctl(state) : '')),
    };
  };

  const probes = { count: 0 };

  const devices = createDevices({
    toolchain: async () => {
      probes.count += 1;

      return platform === 'ios'
        ? { developerDir: '/fixture/Xcode.app/Contents/Developer' }
        : { sdk: '/fixture/sdk' };
    },
    run,
    hubCommand: () => [
      process.execPath,
      fixture,
      '--record',
      record,
      ...(holdStart ? ['--hold-start'] : []),
    ],
    hubIdleStop,
  });

  opened.push(devices);

  const session = { valid: true };

  const hooks = {
    streams: new Set<() => void>(),
    authorized: async () => session.valid,
    heartbeat: 20,
  };

  const routes = mountRoutes(
    '/api',
    createDeviceRoutes(devices, () => hooks),
  );

  return { routes, commands, probes, record, session, devices };
};

const signedInApi = async (devices: Devices) => {
  const config = loadConfig();
  const owner = await createAuthFixture(config.origin);

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    devices,
  });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
  });

  const send = (path: string, cookie?: string, init: RequestInit = {}) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        ...init,
        headers: {
          Host: new URL(config.origin).host,
          Origin: config.origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
      }),
    );

  const signedIn = await send('/api/auth/sign-in', undefined, {
    method: 'POST',
    body: JSON.stringify(owner.credentials),
  });

  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected an owner session.');

  return { send, cookie };
};

const hubStopped = (devices: Devices) =>
  eventually(async () => ((await devices.list()).tools.hub.running ? undefined : true));

const request = (path: string, init?: RequestInit) =>
  new Request(`http://127.0.0.1:4310${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Cookie: 'session=owner',
      ...Object.fromEntries(new Headers(init?.headers)),
    },
  });

type HubRecord = {
  origin?: string;
  requests: { path: string; authorized: boolean; cookie: boolean }[];
  inputs: (number[] | string)[];
  bitrates?: number[];
};

const hubRecord = async (path: string): Promise<HubRecord> =>
  Bun.file(path)
    .json()
    .catch(() => ({ requests: [], inputs: [] }));

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  for (const devices of opened.splice(0)) devices.close();

  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

test('lists simulators with what the machine has, without starting the hub', async () => {
  const { routes, commands } = await mount();
  const response = await routes.fetch(request('/api/devices'));
  const body = await response.json();

  expect(body.devices).toEqual([
    { id: UDID, name: 'Visor iPhone 17', platform: 'ios', version: 'iOS 27.0', booted: true },
  ]);
  expect(body.tools.xcode.path).toBe('/fixture/Xcode.app/Contents/Developer');
  expect(body.tools.hub).toEqual({
    version: expect.stringMatching(/^\d+\.\d+\.\d+/),
    running: false,
  });
  expect(commands).toEqual([
    ['/fixture/Xcode.app/Contents/Developer/usr/bin/simctl', 'list', '-j', 'devices'],
  ]);
});

test('shares one listing between polls close together, and lists again once a device shuts down', async () => {
  const { routes, commands, probes } = await mount();

  const listings = () =>
    commands.filter((command) => command.join(' ').endsWith('simctl list -j devices')).length;

  const poll = async () => (await (await routes.fetch(request('/api/devices'))).json()).devices;

  expect(await poll()).toEqual(await poll());
  expect(listings()).toBe(1);
  expect(probes.count).toBe(1);

  const shutdown = await routes.fetch(request(`/api/devices/${UDID}/shutdown`, { method: 'POST' }));

  expect(shutdown.status).toBe(200);
  await poll();
  expect(listings()).toBe(2);
  expect(probes.count).toBe(2);
});

test('lists again once a device boots', async () => {
  const { routes, commands } = await mount({ platform: 'android' });
  const listings = () => commands.filter((command) => command.includes('-list-avds')).length;

  await routes.fetch(request('/api/devices'));
  await routes.fetch(request('/api/devices'));
  expect(listings()).toBe(1);

  const boot = await routes.fetch(request('/api/devices/emulator-5554/boot', { method: 'POST' }));

  expect(boot.status).toBe(200);
  await routes.fetch(request('/api/devices'));
  expect(listings()).toBe(2);
});

test('refuses device ids that could reach another hub route, and formats it does not offer', async () => {
  const { routes } = await mount();

  for (const path of [
    '/api/devices/..%2Fapi%2Fexec/video?format=h264',
    '/api/devices/%2Fvendor%2Fserve-sim%2Fexec/video?format=h264',
    '/api/devices/a%3Fdevice%3Db/video?format=h264',
  ]) {
    expect((await routes.fetch(request(path))).status).toBe(404);
  }

  expect((await routes.fetch(request(`/api/devices/${UDID}/video?format=exec`))).status).toBe(400);
  expect((await routes.fetch(request(`/api/devices/${UDID}/exec`))).status).toBe(404);
  expect(
    (
      await routes.fetch(
        request(`/api/devices/${UDID}/input`, {
          method: 'POST',
          body: JSON.stringify({ events: [{ type: 'shell', command: 'rm -rf /' }] }),
        }),
      )
    ).status,
  ).toBe(400);
});

test('streams the screen and sends input through only the hub routes Visor names, with its own token', async () => {
  const { routes, record } = await mount();

  await routes.fetch(request('/api/devices'));

  const video = await routes.fetch(request(`/api/devices/${UDID}/video?format=h264`));

  expect(video.status).toBe(200);
  expect(video.headers.get('Cache-Control')).toBe('no-store, no-transform');
  expect([...new Uint8Array(await video.arrayBuffer())]).toEqual([
    0, 0, 0, 4, 4, 0xff, 0xd8, 0xff, 0, 0, 0, 2, 1, 0x42,
  ]);

  const input = await routes.fetch(
    request(`/api/devices/${UDID}/input`, {
      method: 'POST',
      body: JSON.stringify({ events: [{ type: 'button', button: 'home' }] }),
    }),
  );

  expect(input.status).toBe(200);

  const seen = await eventually(async () => {
    const recorded = await hubRecord(record);

    return recorded.inputs.length > 0 && recorded.bitrates?.length === 2 ? recorded : undefined;
  });

  expect(seen.inputs).toEqual([[0x04, ...new TextEncoder().encode('{"button":"home"}')]]);
  expect(seen.requests.every((entry) => entry.authorized && !entry.cookie)).toBe(true);
  expect(new Set(seen.requests.map((entry) => entry.path))).toEqual(
    new Set([
      '/vendor/serve-sim/api',
      '/vendor/serve-sim/grid/api/start',
      `/vendor/serve-sim/helper/${UDID}/stream.avcc`,
      `/vendor/serve-sim/helper/${UDID}/stream-settings`,
      `/vendor/serve-sim/helper/${UDID}/stream.mjpeg`,
      '/vendor/serve-sim/helper/ws',
    ]),
  );
});

test('asks for a fresh keyframe once each viewer gets video, one bitrate nudge at a time', async () => {
  const { routes, record } = await mount();

  const videos = await Promise.all(
    [1, 2].map(async () => routes.fetch(request(`/api/devices/${UDID}/video?format=h264`))),
  );

  await Promise.all(videos.map((video) => video.arrayBuffer()));

  const seen = await eventually(async () => {
    const recorded = await hubRecord(record);

    return recorded.bitrates?.length === 4 ? recorded : undefined;
  });

  expect(seen.bitrates).toEqual([6_000_001, 6_000_000, 6_000_001, 6_000_000]);
});

test('lets the hub go once the page stops reading the screen', async () => {
  const { routes, devices } = await mount({ hubIdleStop: 50 });

  const video = await routes.fetch(request(`/api/devices/${UDID}/video?format=mjpeg`));
  const reader = video.body?.getReader();

  await reader?.read();
  await reader?.cancel();
  await hubStopped(devices);
});

test('lets the hub go once the page that asked for the screen goes away', async () => {
  const { devices } = await mount({ hubIdleStop: 50 });
  const { send, cookie } = await signedInApi(devices);
  const page = new AbortController();

  const video = await send(`/api/devices/${UDID}/video?format=mjpeg`, cookie, {
    signal: page.signal,
  });

  expect(video.status).toBe(200);
  await video.body?.getReader().read();
  page.abort();
  await hubStopped(devices);
});

test('ends the screen when the owner signs out', async () => {
  const { devices } = await mount({ hubIdleStop: 50 });
  const { send, cookie } = await signedInApi(devices);
  const reader = (await send(`/api/devices/${UDID}/video?format=mjpeg`, cookie)).body?.getReader();

  await reader?.read();
  await send('/api/auth/sign-out', cookie, { method: 'POST' });
  expect((await reader?.read())?.done).toBe(true);
  await hubStopped(devices);
});

test('ends the screen once the session that opened it has expired', async () => {
  const { routes, session, devices } = await mount({ hubIdleStop: 50 });

  const reader = (
    await routes.fetch(request(`/api/devices/${UDID}/video?format=mjpeg`))
  ).body?.getReader();

  await reader?.read();
  session.valid = false;
  expect((await reader?.read())?.done).toBe(true);
  await hubStopped(devices);
});

test('leaves a simulator that is off alone when its screen asks for video', async () => {
  const { routes, record } = await mount({ state: 'Shutdown' });

  const video = await routes.fetch(request(`/api/devices/${UDID}/video?format=h264`));

  expect(video.ok).toBe(false);
  expect((await video.json()).error).toBe('The simulator is off. Boot it to see its screen.');
  expect((await hubRecord(record)).requests.map((entry) => entry.path)).not.toContain(
    '/vendor/serve-sim/grid/api/start',
  );
});

test('streams an emulator through the socket Visor holds, each packet behind its length', async () => {
  const { routes, record } = await mount({ platform: 'android' });
  const list = await (await routes.fetch(request('/api/devices'))).json();

  expect(list.devices.map((device: { id: string }) => device.id)).toEqual([
    'emulator-5554',
    'avd:Pixel_Tablet',
  ]);

  const video = await routes.fetch(request('/api/devices/emulator-5554/video?format=h264'));
  const reader = video.body?.getReader();
  const first = await reader?.read();

  expect([...(first?.value ?? [])]).toEqual([0, 0, 0, 5, 0, 0, 0, 1, 0x67]);
  await reader?.cancel();

  await routes.fetch(
    request('/api/devices/emulator-5554/input', {
      method: 'POST',
      body: JSON.stringify({ events: [{ type: 'touch', phase: 'begin', x: 0.5, y: 0.5 }] }),
    }),
  );

  const seen = await eventually(async () => {
    const recorded = await hubRecord(record);

    const touched = recorded.inputs.some(
      (input) => typeof input === 'string' && input.includes('touch'),
    );

    return touched ? recorded : undefined;
  });

  expect(seen.inputs).toContain('{"type":"touch","action":"down","x":0.5,"y":0.5}');
  expect(seen.requests.map((entry) => entry.path)).toEqual(['/vendor/serve-emu/ws']);
});

test("ends an emulator's screen when its socket drops, so the page asks again and gets a new one", async () => {
  const { routes, record, devices } = await mount({ platform: 'android', hubIdleStop: 50 });

  const watch = async () => {
    const video = await routes.fetch(request('/api/devices/emulator-5554/video?format=h264'));
    const reader = video.body?.getReader();

    expect([...((await reader?.read())?.value ?? [])]).toEqual([0, 0, 0, 5, 0, 0, 0, 1, 0x67]);

    return reader;
  };

  const dropped = await watch();
  const { origin } = await hubRecord(record);

  await fetch(`${origin}/__exit`).catch(() => undefined);
  expect((await dropped?.read())?.done).toBe(true);
  await hubStopped(devices);

  await (await watch())?.cancel();
  await hubStopped(devices);
});

const finishPastIdleStop = async (record: string, path: string) => {
  const { origin } = await eventually(async () => {
    const recorded = await hubRecord(record);

    return recorded.requests.some((entry) => entry.path === path) ? recorded : undefined;
  });

  // oxlint-disable-next-line visor/test-sleeps -- outlasts the hub's idle stop, and nothing shows a hub that wasn't stopped
  await Bun.sleep(250);
  await fetch(`${origin}/__attached`).catch(() => undefined);
};

test('keeps the hub up while an emulator boots, however long that takes', async () => {
  const { routes, record } = await mount({
    platform: 'android',
    holdStart: true,
    hubIdleStop: 50,
  });

  const boot = routes.fetch(request('/api/devices/avd:Pixel_Tablet/boot', { method: 'POST' }));

  await finishPastIdleStop(record, '/api/devices/boot');

  const booted = await boot;

  expect(await booted.json()).toMatchObject({ id: 'emulator-5556' });
  expect(booted.status).toBe(200);
});

test('keeps the hub up while the emulator on screen shuts down, then lets it go', async () => {
  const { routes, record, devices } = await mount({
    platform: 'android',
    holdStart: true,
    hubIdleStop: 50,
  });

  const video = await routes.fetch(request('/api/devices/emulator-5554/video?format=h264'));
  const reader = video.body?.getReader();

  await reader?.read();

  const shutdown = routes.fetch(request('/api/devices/emulator-5554/shutdown', { method: 'POST' }));

  await finishPastIdleStop(record, '/api/devices/shutdown');
  expect((await shutdown).status).toBe(200);
  expect((await reader?.read())?.done).toBe(true);
  await hubStopped(devices);
});

const starts = (recorded: HubRecord) =>
  recorded.requests.filter((entry) => entry.path === '/vendor/serve-sim/grid/api/start').length;

const finishAttach = async (record: string, commands: string[][], asked: number) => {
  const { origin } = await eventually(async () => {
    const recorded = await hubRecord(record);

    return starts(recorded) > 0 ? recorded : undefined;
  });

  await eventually(() => commands.length >= asked);
  await fetch(`${origin}/__attached`);
};

test("shows the screen of a simulator that's still attaching from Boot, rather than attaching it twice", async () => {
  const { routes, record, commands } = await mount({ holdStart: true });

  const boot = routes.fetch(request(`/api/devices/${UDID}/boot`, { method: 'POST' }));

  // The list reads Booted as soon as simctl does, so the screen asks while Boot is attaching.
  await eventually(async () => starts(await hubRecord(record)) > 0);

  const video = routes.fetch(request(`/api/devices/${UDID}/video?format=h264`));

  await finishAttach(record, commands, 2);
  expect((await boot).status).toBe(200);
  expect((await video).status).toBe(200);
  expect(starts(await hubRecord(record))).toBe(1);
});

test('lets a screen that went away mid-attach go, and shows the next one once it attaches', async () => {
  const { routes, record, commands } = await mount({ holdStart: true });
  const first = new AbortController();

  const dropped = Promise.resolve(
    routes.fetch(request(`/api/devices/${UDID}/video?format=h264`, { signal: first.signal })),
  ).catch((error: unknown) => error);

  await eventually(async () => starts(await hubRecord(record)) > 0);
  first.abort();
  await dropped;

  const next = routes.fetch(request(`/api/devices/${UDID}/video?format=h264`));

  await finishAttach(record, commands, 2);
  expect((await next).status).toBe(200);
  expect(starts(await hubRecord(record))).toBe(1);
});
