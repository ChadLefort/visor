import type { Application } from '@/server/runtime/application';

// A Beszel hub for the demo and tests: the four collections Visor reads, as a read-only user's API
// token sees them, with readings made up from the clock so every look agrees with the last.

const DEMO_USER = 'demouser0000001';

const base64url = (text: string) =>
  btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

/** A token shaped like PocketBase's for the demo's read-only user, good until `exp`, in seconds. */
export const demoBeszelToken = (exp = 4_102_444_800) =>
  [
    base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' })),
    base64url(JSON.stringify({ id: DEMO_USER, exp, type: 'auth', refreshable: false })),
    'demo-signature',
  ].join('.');

export const DEMO_BESZEL = { url: 'http://beszel.demo.invalid', token: demoBeszelToken() } as const;

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

type DemoContainer = { name: string; cpu: number; memory: number; recv: number; sent: number };

type DemoSystem = {
  id: string;
  name: string;
  os: string;
  cpuModel: string;
  cores: number;
  uptimeDays: number;
  cpu: number;
  swing: number;
  memory: { total: number; used: number };
  disk: { total: number; used: number };
  network: { recv: number; sent: number };
  temperature?: number;
  containers: DemoContainer[];
  status: 'up' | 'down' | 'paused' | 'pending';
};

const container = (name: string, cpu: number, memory: number, recv: number, sent: number) => ({
  name,
  cpu,
  memory,
  recv,
  sent,
});

/** Five invented systems, sized like a small home server fleet. */
const DEMO_SYSTEMS: readonly DemoSystem[] = [
  {
    id: 'g1ad0s000000001',
    name: 'GLaDOS',
    os: 'Proxmox VE 9.0',
    cpuModel: 'AMD Ryzen 9 7950X',
    cores: 16,
    uptimeDays: 41,
    cpu: 18,
    swing: 4,
    memory: { total: 96, used: 58.6 },
    disk: { total: 1900, used: 900 },
    network: { recv: 2.1 * MIB, sent: 0.6 * MIB },
    temperature: 52,
    containers: [],
    status: 'up',
  },
  {
    id: 'at1as0000000002',
    name: 'atlas',
    os: 'Ubuntu 24.04.3 LTS',
    cpuModel: 'QEMU Virtual CPU',
    cores: 4,
    uptimeDays: 12,
    cpu: 34,
    swing: 8,
    memory: { total: 16, used: 11.5 },
    disk: { total: 254, used: 205.7 },
    network: { recv: 1.4 * MIB, sent: 0.9 * MIB },
    containers: [
      container('immich-machine-learning', 22, 2150, 12_000, 4000),
      container('immich-server', 7, 1330, 380_000, 210_000),
      container('paperless', 3, 640, 18_000, 6000),
      container('open-webui', 2, 720, 9000, 3000),
      container('immich-postgres', 2, 410, 40_000, 52_000),
      container('pihole-unbound', 1, 120, 64_000, 58_000),
      container('swag', 1, 96, 420_000, 610_000),
      container('vaultwarden', 0.4, 48, 2000, 1000),
      container('beszel-agent', 0.2, 18, 1000, 1000),
    ],
    status: 'up',
  },
  {
    id: 'pb0dy0000000003',
    name: 'pbody',
    os: 'Ubuntu 24.04.3 LTS',
    cpuModel: 'QEMU Virtual CPU',
    cores: 4,
    uptimeDays: 12,
    cpu: 22,
    swing: 3,
    memory: { total: 8, used: 4.6 },
    disk: { total: 126, used: 49 },
    network: { recv: 0.4 * MIB, sent: 0.3 * MIB },
    containers: [
      container('homeassistant', 9, 820, 120_000, 90_000),
      container('mosquitto', 0.6, 24, 30_000, 30_000),
      container('esphome', 0.4, 210, 4000, 2000),
      container('beszel-agent', 0.2, 16, 1000, 1000),
    ],
    status: 'up',
  },
  {
    id: 'whea71ey0000004',
    name: 'Wheatley',
    os: 'Debian GNU/Linux 13',
    cpuModel: 'Cortex-A72',
    cores: 4,
    uptimeDays: 63,
    cpu: 9,
    swing: 2,
    memory: { total: 3.8, used: 1.7 },
    disk: { total: 117, used: 61 },
    network: { recv: 0.2 * MIB, sent: 0.1 * MIB },
    temperature: 48,
    containers: [
      container('zigbee2mqtt', 4, 160, 22_000, 18_000),
      container('pihole', 1.2, 110, 40_000, 44_000),
      container('beszel-agent', 0.3, 14, 1000, 1000),
    ],
    status: 'up',
  },
  {
    id: 'c0re2er00000005',
    name: 'Core-Zero',
    os: 'Debian GNU/Linux 13',
    cpuModel: 'Cortex-A53',
    cores: 4,
    uptimeDays: 63,
    cpu: 6,
    swing: 1.5,
    memory: { total: 0.42, used: 0.3 },
    disk: { total: 29, used: 9.6 },
    network: { recv: 24_000, sent: 11_000 },
    temperature: 41,
    containers: [
      container('pihole', 2, 90, 14_000, 9000),
      container('beszel-agent', 0.4, 12, 1000, 1000),
    ],
    status: 'up',
  },
];

// A steady wobble about each value, the same for the same minute.
const wave = (at: number, seed: number) => {
  const step = at / MINUTE;

  return Math.sin(step * 0.21 + seed) * 0.6 + Math.sin(step * 0.057 + seed * 2) * 0.4;
};

const seedOf = (id: string) => [...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 17;

const pocketTime = (at: number) => new Date(at).toISOString().replace('T', ' ');

const statsAt = (system: DemoSystem, at: number) => {
  const seed = seedOf(system.id);
  const cpu = Math.max(0.5, system.cpu + system.swing * 2.5 * wave(at, seed));
  const used = system.memory.used * (1 + 0.01 * wave(at, seed + 1));
  const flow = 1 + 0.4 * wave(at, seed + 2);

  return {
    cpu: Math.round(cpu * 100) / 100,
    m: system.memory.total,
    mu: used,
    mp: Math.round((used / system.memory.total) * 10_000) / 100,
    mem: [Math.round(system.memory.total * GIB), Math.round(used * GIB), Math.round(GIB / 2), 0],
    d: system.disk.total,
    du: system.disk.used,
    dp: Math.round((system.disk.used / system.disk.total) * 10_000) / 100,
    b: [Math.round(system.network.sent * flow), Math.round(system.network.recv * flow)],
    dio: [Math.round(6 * MIB * flow), Math.round(11 * MIB * flow)],
    la: [cpu / 25, cpu / 28, cpu / 30],
  };
};

const containersAt = (system: DemoSystem, at: number) =>
  system.containers.map((item, index) => ({
    n: item.name,
    c: Math.round(item.cpu * (1 + 0.2 * wave(at, index)) * 100) / 100,
    m: item.memory,
    b: [item.sent, item.recv],
  }));

const INTERVALS: Record<string, { minutes: number; keep: number }> = {
  '1m': { minutes: 1, keep: 60 * MINUTE },
  '10m': { minutes: 10, keep: DAY / 2 },
  '20m': { minutes: 20, keep: DAY },
  '120m': { minutes: 120, keep: 7 * DAY },
  '480m': { minutes: 480, keep: 30 * DAY },
};

type Filter = { type?: string; system?: string; created?: string };

/** The few filters Visor sends: `type`, `system` and `created>=`, joined with `&&`. */
const parseFilter = (filter: string | null): Filter => {
  const parsed: Filter = {};

  for (const part of (filter ?? '').split('&&')) {
    const match = /^\s*(type|system|created)\s*(>=|=)\s*'([^']*)'\s*$/.exec(part);

    if (match?.[1] === 'type' || match?.[1] === 'system' || match?.[1] === 'created')
      parsed[match[1]] = match[3];
  }

  return parsed;
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type Clock = { now: () => number; started: number };

// The records Beszel keeps of a type: one per interval, back as far as it keeps them or `since`.
const recordTimes = (type: string, since: number, now: number) => {
  const interval = INTERVALS[type];

  if (!interval) return [];

  const step = interval.minutes * MINUTE;
  const last = Math.floor(now / step) * step;
  const first = Math.max(since, last - interval.keep);
  const times = [];

  for (let at = last; at >= first; at -= step) times.unshift(at);

  return times;
};

const systemRecord = (system: DemoSystem, { now, started }: Clock) => {
  const stats = statsAt(system, now());

  return {
    id: system.id,
    name: system.name,
    status: system.status,
    host: '10.0.0.0',
    port: '45876',
    updated: pocketTime(system.status === 'down' ? started - 9 * MINUTE : now()),
    info:
      system.status === 'pending'
        ? {}
        : {
            u: system.uptimeDays * 86_400 + Math.floor((now() - started) / 1000),
            cpu: stats.cpu,
            mp: stats.mp,
            dp: stats.dp,
            la: stats.la,
            t: system.cores,
            v: '0.21.1',
            bb: stats.b[0] + stats.b[1],
            ...(system.temperature ? { dt: system.temperature } : {}),
          },
  };
};

const detailsRecord = (system: DemoSystem) => ({
  id: system.id,
  system: system.id,
  hostname: system.name.toLowerCase(),
  cores: system.cores,
  threads: system.cores,
  cpu: system.cpuModel,
  os_name: system.os,
  arch: 'x86_64',
  memory: Math.round(system.memory.total * GIB),
});

// The four collections Visor reads, as their records stand now. A system that's down sends none.
const demoCollections = (
  systems: readonly DemoSystem[],
  clock: Clock,
): Record<string, (filter: Filter) => unknown[]> => {
  const reporting = () => systems.filter((system) => system.status !== 'down');

  return {
    systems: () => systems.map((system) => systemRecord(system, clock)),
    system_details: () => systems.map(detailsRecord),
    system_stats: ({ type = '1m', system: only, created }) => {
      const since = created ? Date.parse(created.replace(' ', 'T')) : 0;

      return reporting()
        .filter((system) => !only || only === system.id)
        .flatMap((system) =>
          recordTimes(type, since, clock.now()).map((at) => ({
            system: system.id,
            type,
            created: pocketTime(at),
            stats: statsAt(system, at),
          })),
        )
        .sort((a, b) => a.created.localeCompare(b.created));
    },
    container_stats: ({ created }) =>
      reporting()
        .filter((system) => system.containers.length)
        .map((system) => ({
          system: system.id,
          type: '1m',
          created: pocketTime(Math.floor(clock.now() / MINUTE) * MINUTE),
          stats: containersAt(system, clock.now()),
        }))
        .filter((record) => !created || record.created >= created),
  };
};

/** A page of a collection, as PocketBase lists it. */
const listPage = (records: unknown[], url: URL) => {
  const sorted = url.searchParams.get('sort') === '-created' ? records.toReversed() : records;
  const page = Number(url.searchParams.get('page') ?? 1);
  const perPage = Math.min(1000, Number(url.searchParams.get('perPage') ?? 30));

  return json(200, {
    page,
    perPage,
    totalItems: -1,
    totalPages: -1,
    items: sorted.slice((page - 1) * perPage, page * perPage),
  });
};

export type DemoBeszelOptions = {
  now?: () => number;
  /** Systems in place of the homelab's five. */
  systems?: DemoSystem[];
};

/** The fake hub: its `fetch`, the requests it saw, and handles to change what it reports. */
export const createDemoBeszel = ({
  now = Date.now,
  systems = structuredClone([...DEMO_SYSTEMS]),
}: DemoBeszelOptions = {}) => {
  const collections = demoCollections(systems, { now, started: now() });
  const accepted = new Set<string>([DEMO_BESZEL.token]);
  const requests: { method: string; path: string; authorized: boolean }[] = [];

  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const authorized = accepted.has(request.headers.get('authorization') ?? '');

    requests.push({ method: request.method, path: `${url.pathname}${url.search}`, authorized });

    if (url.origin !== DEMO_BESZEL.url) throw new TypeError('fetch failed');

    if (request.method !== 'GET') return json(404, { message: 'Not found.' });

    // A user sees only their own record, and a guest none.
    if (url.pathname === `/api/collections/users/records/${DEMO_USER}`)
      return authorized ? json(200, { id: DEMO_USER }) : json(404, { message: 'Not found.' });

    const name = /^\/api\/collections\/([a-z_]+)\/records$/.exec(url.pathname)?.[1];
    const collection = name && collections[name];

    if (!collection) return json(404, { message: 'Not found.' });

    // PocketBase reads a token it doesn't take as a guest's, whose lists are empty.
    return listPage(authorized ? collection(parseFilter(url.searchParams.get('filter'))) : [], url);
  }) as typeof globalThis.fetch;

  return {
    fetch,
    requests,
    /** Stops taking the demo's token, as a new password for its user does. */
    revokeToken: () => accepted.clear(),
    system: (name: string) => {
      const found = systems.find((system) => system.name === name);

      if (!found) throw new Error(`No demo system ${name}`);

      return found;
    },
    /** Connects Beszel in the demo's profile. */
    seed: async (app: Pick<Application, 'beszel'>) => {
      await app.beszel.save({ ...DEMO_BESZEL });
    },
  };
};

export type DemoBeszel = ReturnType<typeof createDemoBeszel>;
