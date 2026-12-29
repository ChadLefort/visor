import { afterEach, expect, test } from 'bun:test';

import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';
import { FRAME_SYSTEMS_MAX, FrameServersSchema } from '@visor/frame-shared/wire/servers';
import { BeszelUpdateSchema, serverNeeds } from '@visor/shared/integrations/beszel';
import {
  DISK_FULL_PERCENT,
  SERVER_TEXT_MAX,
  ServerSystemSchema,
} from '@visor/shared/integrations/beszel-system';
import { eventually } from '@visor/testing/eventually.fixture';
import { Hono } from 'hono';
import * as mini from 'zod/mini';

import { createDemoBeszel } from '~/demo/beszel';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { createMemorySecretRows } from '~/server/database/secret-rows';

import { applyBeszelUpdate } from './config';
import { parseContainerInspect, sanitizeContainerLogs } from './inspect';
import { systemOf } from './readings';
import { createBeszelRoutes } from './route';
import { openBeszel } from './service';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const NOW = Date.parse('2026-11-13T15:30:20.000Z');

const { credentials, tokenExpiring } = createDemoBeszel();

const connected = async (hub = createDemoBeszel({ now: () => NOW })) => {
  const rows = createMemorySecretRows();
  const beszel = openBeszel({ row: rows('beszel'), fetch: hub.fetch, now: () => NOW });

  cleanup.push(beszel.close);

  const view = await beszel.save({ ...credentials });

  return { hub, beszel, rows, view };
};

test('a new hub needs the token again; the same one keeps it', () => {
  const saved = { url: 'https://beszel.example', token: 'saved.token.here' };

  expect(applyBeszelUpdate(saved, { url: 'https://beszel.example/path' })).toEqual(saved);
  expect(applyBeszelUpdate(saved, { url: 'https://beszel.example', token: ' new.token ' })).toEqual(
    {
      url: 'https://beszel.example',
      token: 'new.token',
    },
  );
  expect(applyBeszelUpdate(saved, { url: 'https://other.example' })).toEqual({
    url: 'https://other.example',
  });
  expect(applyBeszelUpdate(saved, { remove: true })).toEqual({});
});

test('an update needs a web address, and a token without spaces', () => {
  expect(BeszelUpdateSchema.safeParse({ url: 'ftp://beszel', token: 'a.b.c' }).success).toBe(false);
  expect(
    BeszelUpdateSchema.safeParse({ url: 'https://beszel.example', token: 'a b' }).success,
  ).toBe(false);
  expect(
    BeszelUpdateSchema.safeParse({
      url: 'https://beszel.example',
      email: 'a@example.com',
      password: 'x',
    }).success,
  ).toBe(false);
  expect(BeszelUpdateSchema.parse({ url: 'https://beszel.example', token: ' a.b.c ' })).toEqual({
    url: 'https://beszel.example',
    token: 'a.b.c',
  });
});

test('saving reads with the token, and Connectors sees the systems and when it expires, never it', async () => {
  const { hub, view, rows } = await connected();

  expect(view).toEqual({
    url: credentials.url,
    tokenSet: true,
    expiresAt: '2100-01-01T00:00:00.000Z',
    status: { connected: true, systems: 5 },
    connection: { state: 'on', text: 'Connected' },
    facts: ['5 systems'],
  });
  expect(JSON.stringify(view)).not.toContain(credentials.token);
  expect(await rows('beszel').read()).toEqual({ ...credentials });
  expect(hub.requests.every((request) => request.method === 'GET' && request.authorized)).toBe(
    true,
  );
});

test('the overview has every system with its last hour of CPU', async () => {
  const { beszel } = await connected();
  const overview = await beszel.overview('1h');

  expect(overview.connected).toBe(true);
  expect(overview.url).toBe(credentials.url);
  expect(overview.systems.map((system) => system.name)).toEqual([
    'GLaDOS',
    'atlas',
    'pbody',
    'Wheatley',
    'Core-Zero',
  ]);

  const atlas = overview.systems[1];

  expect(atlas?.spark.length).toBe(61);
  expect(atlas?.memory?.total).toBe(16 * 1024 ** 3);
  expect(atlas?.diskPercent).toBeCloseTo(81, 0);
  expect(atlas?.disk?.total).toBe(254 * 1024 ** 3);
  expect(atlas?.containers).toBe(9);
  expect(atlas?.os).toBe('Ubuntu 24.04.3 LTS');
  expect(atlas?.agent).toBe('0.21.1');
  expect(overview.systems[0]?.containers).toBeUndefined();
  expect(overview.systems[0]?.temperature).toBe(52);
});

test('the overview has the busiest containers across every system, as the frame gets them', async () => {
  const { beszel } = await connected();
  const api = new Hono<ApiEnv>().basePath('/api').route('/', createBeszelRoutes(beszel));
  const response = await api.request('/api/servers?range=1h');
  const overview = await beszel.overview('1h');

  expect(await response.json()).toEqual(overview);
  expect(overview.containers).toEqual(beszel.frame.snapshot().containers);
  expect(overview.containers).toHaveLength(8);
  expect(overview.containers?.[0]).toMatchObject({
    name: 'immich-machine-learning',
    system: 'atlas',
  });
  expect(overview.containers?.map((item) => item.cpu)).toEqual(
    overview.containers?.map((item) => item.cpu).toSorted((a, b) => b - a),
  );
});

test('the overview warns of a disk at 80% or more, worded for every client', async () => {
  const { hub, beszel } = await connected();
  const overview = await beszel.overview('1h');

  expect(overview.notices).toEqual([
    {
      system: hub.system('atlas').id,
      name: 'atlas',
      text: "atlas's disk is 81% full: 206 of 254 GB.",
    },
  ]);
});

test('a down system gets its own warning and none for its disk', async () => {
  const { hub, beszel } = await connected();

  hub.system('Core-Zero').status = 'down';
  hub.system('Core-Zero').disk.used = 29 * 0.95;
  await beszel.refresh();

  expect((await beszel.overview('1h')).notices.map((notice) => notice.text)).toEqual([
    "atlas's disk is 81% full: 206 of 254 GB.",
    'Core-Zero is down. Beszel has lost touch with it.',
  ]);
});

test('longer ranges read Beszel’s longer records, once a minute at most', async () => {
  const { hub, beszel } = await connected();
  const before = hub.requests.length;
  const week = await beszel.overview('1w');

  expect(week.systems[0]?.spark.length).toBe(84);
  await beszel.overview('1w');

  const reads = hub.requests.slice(before).map((request) => decodeURIComponent(request.path));

  expect(reads).toHaveLength(1);
  expect(reads[0]).toContain("type='120m'");
});

test('a server’s page has its charts and its containers, busiest first', async () => {
  const { beszel } = await connected();
  const atlas = (await beszel.overview('1h')).systems[1];

  if (!atlas) throw new Error('No atlas');

  const detail = await beszel.detail(atlas.id, '1h');
  const { series } = detail;

  expect(series.at).toHaveLength(61);

  for (const list of [
    series.cpu,
    series.memory,
    series.recv,
    series.sent,
    series.read,
    series.write,
  ]) {
    expect(list).toHaveLength(61);
  }

  expect(detail.containers[0]).toMatchObject({
    id: 'a71a50000001',
    name: 'immich-machine-learning',
    image: 'ghcr.io/immich-app/immich-machine-learning:release',
    status: 'Up 12 days (healthy)',
    health: 'healthy',
    ports: '3003',
    cpu: expect.any(Number),
    memory: expect.any(Number),
    recv: 12_000,
    sent: 4000,
  });
  expect(detail.containers.map((item) => item.cpu)).toEqual(
    detail.containers.map((item) => item.cpu).toSorted((a, b) => b - a),
  );
  expect(detail.containerSeries?.at).toHaveLength(60);
  expect(detail.containerSeries?.items).toHaveLength(5);
  expect(detail.system.disks?.[0]).toMatchObject({
    name: '/mnt/media',
    percent: 62,
    used: 2480 * 1024 ** 3,
    total: 4000 * 1024 ** 3,
  });
  expect(detail.system.temperatures?.map((sensor) => sensor.name)).toEqual([
    'Package id 0',
    'nvme0',
  ]);
  expect(detail.system.thermal).toMatchObject({
    grouped: false,
    total: 2,
    zones: [{ name: 'Package id 0' }, { name: 'nvme0' }],
  });
  expect(detail.series.temperature).toHaveLength(61);
  expect(detail.system.services).toEqual({ total: 94, failed: 0 });
  expect(detail.system.updates).toEqual({ total: 3, security: 1 });

  const month = await beszel.detail(atlas.id, '30d');

  expect(month.series.at.length).toBe(90);
  await expect(beszel.detail('nosuchsystem', '1h')).rejects.toThrow('Beszel has no such system.');
});

test('a system that goes down or a disk past 90% lands in Needs you until it clears', async () => {
  const { hub, beszel } = await connected();

  expect(beszel.alerts()).toEqual([]);

  hub.system('Core-Zero').status = 'down';
  hub.system('atlas').disk.used = 254 * 0.93;
  await beszel.refresh();

  const alerts = beszel.alerts();

  expect(alerts.map(({ name, kind }) => `${name} ${kind}`)).toEqual([
    'atlas disk',
    'Core-Zero down',
  ]);
  expect(alerts[0]?.percent).toBeGreaterThanOrEqual(DISK_FULL_PERCENT);

  const needs = serverNeeds(alerts);

  expect(needs.map((need) => need.title)).toEqual(["atlas's disk is full", 'Core-Zero is down']);
  expect(needs[1]?.target).toEqual({ kind: 'server', id: hub.system('Core-Zero').id });

  await beszel.refresh();
  expect(serverNeeds(beszel.alerts())).toEqual(needs);

  hub.system('Core-Zero').status = 'up';
  hub.system('atlas').disk.used = 200;
  await beszel.refresh();
  expect(beszel.alerts()).toEqual([]);
});

test("a token Beszel no longer takes says so, though a guest's lists come back empty", async () => {
  const { hub, beszel } = await connected();

  hub.revokeToken();
  await beszel.refresh();

  expect((await beszel.settings()).status).toEqual({
    connected: false,
    error: expect.stringContaining('didn’t take the API token'),
  });
  expect((await beszel.overview('1h')).systems).toHaveLength(5);
});

test('an expired token is never sent, and says when it expired', async () => {
  const rows = createMemorySecretRows();
  const hub = createDemoBeszel({ now: () => NOW });
  const beszel = openBeszel({ row: rows('beszel'), fetch: hub.fetch, now: () => NOW });

  cleanup.push(beszel.close);

  const view = await beszel.save({ url: credentials.url, token: tokenExpiring(1_700_000_000) });

  expect(view.status).toEqual({
    connected: false,
    error: expect.stringContaining('expired on 2023-11-14'),
  });
  expect(view.expiresAt).toBe('2023-11-14T22:13:20.000Z');
  expect(hub.requests).toEqual([]);
  expect(beszel.alerts()).toEqual([]);
});

test('each minute reads only the newest records, and the hour moves on', async () => {
  let clock = NOW;
  const hub = createDemoBeszel({ now: () => clock });
  const rows = createMemorySecretRows();
  const beszel = openBeszel({ row: rows('beszel'), fetch: hub.fetch, now: () => clock });

  cleanup.push(beszel.close);
  await beszel.save({ ...credentials });

  const first = (await beszel.overview('1h')).systems[1]?.spark ?? [];

  clock += 60_000;
  await beszel.refresh();

  const stats = hub.requests
    .filter((request) => request.path.includes('/system_stats/'))
    .map((request) => new URL(request.path, credentials.url).searchParams.get('filter'));

  const newest = new Date((first.at(-1)?.[0] ?? 0) - 60_000).toISOString().replace('T', ' ');

  expect(stats.at(-1)).toContain(`created>='${newest}'`);

  const second = (await beszel.overview('1h')).systems[1]?.spark ?? [];

  expect(second).toHaveLength(61);
  expect(second[0]?.[0]).toBe((first[0]?.[0] ?? 0) + 60_000);
  expect(second.at(-1)?.[0]).toBe((first.at(-1)?.[0] ?? 0) + 60_000);
});

test('a redirect is never followed, so the token stays with Beszel', async () => {
  const seen: RequestInit[] = [];

  const fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(init ?? {});

    return new Response(null, { status: 302, headers: { location: 'https://elsewhere.example' } });
  }) as typeof globalThis.fetch;

  const rows = createMemorySecretRows();
  const beszel = openBeszel({ row: rows('beszel'), fetch, now: () => NOW });

  cleanup.push(beszel.close);

  const view = await beszel.save({ ...credentials });

  expect(view.status?.error).toBe(
    'Beszel redirected Visor elsewhere. Use the address Beszel finally opens at.',
  );
  expect(seen.every((init) => init.redirect === 'manual')).toBe(true);
});

test('an unreachable hub keeps the last reading and logs no secret', async () => {
  const logging = getConfig();
  const records: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      { category: ['visor', 'beszel'], sinks: ['capture'], lowestLevel: 'debug' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });

  cleanup.push(async () => {
    if (logging) await configure({ ...logging, reset: true });
  });

  let away = false;
  const hub = createDemoBeszel({ now: () => NOW });

  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (away) throw new TypeError('fetch failed');

    return hub.fetch(input, init);
  }) as typeof globalThis.fetch;

  const { beszel } = await connected({ ...hub, fetch });

  away = true;
  await beszel.refresh();

  const overview = await beszel.overview('1h');

  expect(overview.connected).toBe(false);
  expect(overview.error).toBe('Beszel did not answer.');
  expect(overview.systems).toHaveLength(5);
  expect(beszel.frame.snapshot().systems).toHaveLength(5);
  expect(records.length).toBeGreaterThan(0);
  expect(JSON.stringify(records)).not.toContain(credentials.token);
});

test('the frame gets each system’s hour and the busiest containers across them', async () => {
  const { beszel } = await connected();
  let changes = 0;
  const stop = beszel.frame.subscribe(() => changes++);

  await beszel.refresh();
  stop();

  const servers = beszel.frame.snapshot();

  expect(changes).toBe(1);
  expect(servers.connected).toBe(true);
  expect(servers.systems[1]?.history.cpu).toHaveLength(61);
  expect(servers.containers).toHaveLength(8);
  expect(servers.containers[0]).toMatchObject({ name: 'immich-machine-learning', system: 'atlas' });
  expect(servers.containers.map((item) => item.system)).toContain('pbody');
});

test('the frame gets at most the systems its section holds, so the section never drops', async () => {
  const template = createDemoBeszel().system('GLaDOS');

  const systems = Array.from({ length: 40 }, (_, index) => ({
    ...structuredClone(template),
    id: `node${String(index).padStart(11, '0')}`,
    name: `node ${String(index).padStart(2, '0')}`,
  }));

  const { beszel } = await connected(createDemoBeszel({ now: () => NOW, systems }));
  const servers = beszel.frame.snapshot();

  expect((await beszel.overview('1h')).systems).toHaveLength(40);
  expect(servers.systems.map((system) => system.name)).toEqual(
    systems.slice(0, FRAME_SYSTEMS_MAX).map((system) => system.name),
  );
  expect(mini.safeParse(FrameServersSchema, servers).success).toBe(true);
});

test("cuts a system's and its disks' names to the schema's limit, so a long one never drops the section", () => {
  const long = 'x'.repeat(SERVER_TEXT_MAX + 50);

  const system = systemOf(
    {
      id: 'abcdefghijklmno',
      name: long,
      status: 'up',
      updated: '2026-11-13 15:30:00.000Z',
      info: { cpu: 4, mp: 40, dp: 50, efs: { [long]: 61 } },
    },
    undefined,
    undefined,
    undefined,
  );

  expect(system.name).toHaveLength(SERVER_TEXT_MAX);
  expect(system.disks).toEqual([{ name: long.slice(0, SERVER_TEXT_MAX), percent: 61 }]);
  expect(mini.safeParse(ServerSystemSchema, system).success).toBe(true);
});

test('saving while a read is going answers for the saved token, not the read', async () => {
  const hub = createDemoBeszel({ now: () => NOW });
  const held: (() => void)[] = [];
  let hold = false;

  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (hold) {
      await new Promise<void>((resolve) => {
        held.push(resolve);
      });
    }

    return hub.fetch(input, init);
  }) as typeof globalThis.fetch;

  const { beszel } = await connected({ ...hub, fetch });

  hold = true;

  const reading = beszel.refresh();

  await eventually(() => held.length === 5, { message: 'The read never reached Beszel.' });

  const saving = beszel.save({ url: credentials.url, token: tokenExpiring(1_700_000_000) });

  hold = false;

  for (const release of held.splice(0)) release();

  await reading;

  expect((await saving).status).toEqual({
    connected: false,
    error: expect.stringContaining('expired on 2023-11-14'),
  });
});

test('disconnecting forgets the hub and clears what it reported', async () => {
  const { beszel, rows } = await connected();
  const view = await beszel.save({ remove: true });

  expect(view).toEqual({
    tokenSet: false,
    connection: { state: 'off', text: 'Not set up' },
    facts: [],
  });
  expect(await rows('beszel').read()).toBeUndefined();
  expect(await beszel.overview('1h')).toEqual({
    connected: false,
    range: '1h',
    systems: [],
    notices: [],
  });
  expect(beszel.frame.snapshot()).toEqual({ connected: false, systems: [], containers: [] });
});

test('fleet containers route lists every container across systems and exposes detail, logs and inspect', async () => {
  const { hub, beszel } = await connected();
  const api = new Hono<ApiEnv>().basePath('/api').route('/', createBeszelRoutes(beszel));
  const atlasId = hub.system('atlas').id;

  const fleet = await api.request('/api/servers/containers');

  expect(fleet.status).toBe(200);

  const fleetBody = (await fleet.json()) as {
    connected: boolean;
    containers: {
      id?: string;
      name: string;
      system: string;
      systemId: string;
      updatable?: boolean;
    }[];
  };

  expect(fleetBody.connected).toBe(true);
  expect(fleetBody.containers).toHaveLength(18);
  expect(fleetBody.containers.filter((item) => item.updatable).map((item) => item.name)).toEqual([
    'zigbee2mqtt',
    'open-webui',
  ]);

  const detailResponse = await api.request(
    `/api/servers/${atlasId}/containers/a71a50000002?range=24h`,
  );

  expect(detailResponse.status).toBe(200);

  const detail = (await detailResponse.json()) as {
    container: { name: string; image: string; ports: string };
    series: { at: number[]; cpu: number[]; memory: number[]; recv: number[]; sent: number[] };
  };

  expect(detail.container).toMatchObject({
    name: 'immich-server',
    image: 'ghcr.io/immich-app/immich-server:release',
    ports: '2283',
  });
  expect(detail.series.at.length).toBeGreaterThan(20);
  expect(detail.series.cpu).toHaveLength(detail.series.at.length);

  const logsResponse = await api.request(`/api/servers/${atlasId}/containers/a71a50000002/logs`);

  expect(logsResponse.status).toBe(200);
  expect(await logsResponse.json()).toMatchObject({
    available: true,
    logs: expect.stringContaining('[immich-server]'),
  });

  const infoResponse = await api.request(`/api/servers/${atlasId}/containers/a71a50000002/info`);

  expect(infoResponse.status).toBe(200);
  expect(await infoResponse.json()).toMatchObject({
    available: true,
    info: {
      id: 'a71a50000002',
      name: 'immich-server',
      image: 'ghcr.io/immich-app/immich-server:release',
      compose: { project: 'immich', service: 'immich-server' },
      ports: [{ containerPort: '2283/tcp', hostIp: '0.0.0.0', hostPort: '2283' }],
      mounts: [{ type: 'bind', destination: '/config', rw: true }],
    },
  });

  await expect(beszel.containerLogs(atlasId, 'b0d000000001')).rejects.toThrow(
    'Beszel has no such container.',
  );

  hub.setContainerDetails(false);

  const disabledLogs = await beszel.containerLogs(atlasId, 'a71a50000002');
  const disabledInfo = await beszel.containerInfo(atlasId, 'a71a50000002');

  expect(disabledLogs).toEqual({
    available: false,
    logs: '',
    reason: 'Container details are unavailable on this Beszel hub.',
  });
  expect(disabledInfo).toEqual({
    available: false,
    reason: 'Container details are unavailable on this Beszel hub.',
  });
});

test('an unhealthy container shows in overview notices and Needs you until it recovers', async () => {
  const { hub, beszel } = await connected();
  const immich = hub.system('atlas').containers.find((item) => item.name === 'immich-server');

  if (!immich) throw new Error('No immich-server');

  immich.health = 3;
  immich.status = 'Up 12 days (unhealthy)';
  await beszel.refresh();

  const overview = await beszel.overview('1h');

  expect(overview.notices.map((notice) => notice.text)).toContain(
    "atlas's immich-server container is unhealthy.",
  );
  expect(overview.systems[1]?.unhealthyContainers).toBe(1);

  const needs = serverNeeds(beszel.alerts());

  expect(needs).toEqual([
    expect.objectContaining({
      title: 'immich-server is unhealthy',
      action: 'Check the container',
      reason: 'Reported unhealthy on atlas',
      target: { kind: 'server', id: hub.system('atlas').id },
    }),
  ]);

  immich.health = 2;
  immich.status = 'Up 12 days (healthy)';
  await beszel.refresh();

  expect(beszel.alerts()).toEqual([]);
});

test('container inspect strips environment variables and logs strip ANSI escapes', () => {
  const parsed = parseContainerInspect(
    JSON.stringify({
      Id: 'abcdef1234567890abcdef123456',
      Name: '/api',
      Config: {
        Image: 'ghcr.io/example/api:1.2.3',
        Env: ['API_SECRET=super-secret-value', 'DATABASE_URL=postgres://user:pass@db/app'],
        Cmd: ['bun', 'run', 'start'],
        Labels: {
          'com.docker.compose.project': 'stack',
          'com.docker.compose.service': 'api',
          'custom.secret.label': 'do-not-expose',
        },
      },
      State: { Status: 'running', Running: true, FinishedAt: '0001-01-01T00:00:00Z' },
    }),
    'abcdef123456',
  );

  expect(parsed).toMatchObject({
    id: 'abcdef123456',
    name: 'api',
    image: 'ghcr.io/example/api:1.2.3',
    command: ['bun', 'run', 'start'],
    compose: { project: 'stack', service: 'api' },
  });
  expect(JSON.stringify(parsed)).not.toContain('super-secret-value');
  expect(JSON.stringify(parsed)).not.toContain('do-not-expose');
  expect(parsed?.state?.finishedAt).toBeUndefined();

  const esc = String.fromCharCode(27);
  const cleaned = sanitizeContainerLogs(`${esc}[32mINFO${esc}[0m ready\r\nok`);

  expect(cleaned).toEqual({ logs: 'INFO ready\nok', truncated: false });
});
