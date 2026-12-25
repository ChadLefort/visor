import type { Application } from '~/server/runtime/application';

const DEMO_USER = 'demouser0000001';

const base64url = (text: string) =>
  btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

const demoBeszelToken = (exp: number) =>
  [
    base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' })),
    base64url(JSON.stringify({ id: DEMO_USER, exp, type: 'auth', refreshable: false })),
    'demo-signature',
  ].join('.');

const DEMO_BESZEL = {
  url: 'http://beszel.demo.invalid',
  token: demoBeszelToken(4_102_444_800),
} as const;

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

type DemoContainer = {
  id: string;
  name: string;
  image: string;
  status: string;
  health: 0 | 1 | 2 | 3;
  ports: string;
  updatable?: boolean;
  composeProject: string;
  cpu: number;
  memory: number;
  recv: number;
  sent: number;
};

type DemoExtraDisk = {
  name: string;
  total: number;
  used: number;
};

type DemoSystem = {
  id: string;
  name: string;
  os: string;
  kernel?: string;
  cpuModel: string;
  cores: number;
  uptimeDays: number;
  cpu: number;
  swing: number;
  memory: { total: number; used: number };
  disk: { total: number; used: number };
  extraDisks?: DemoExtraDisk[];
  network: { recv: number; sent: number };
  temperature?: number;
  sensors?: Record<string, number>;
  services?: [number, number];
  updates?: [number, number?];
  containers: DemoContainer[];
  status: 'up' | 'down' | 'paused' | 'pending';
};

const container = (
  id: string,
  name: string,
  cpu: number,
  memory: number,
  recv: number,
  sent: number,
  meta: {
    image: string;
    status: string;
    health?: 0 | 1 | 2 | 3;
    ports?: string;
    updatable?: boolean;
    composeProject: string;
  },
): DemoContainer => ({
  id,
  name,
  image: meta.image,
  status: meta.status,
  health: meta.health ?? 0,
  ports: meta.ports ?? '',
  ...(meta.updatable ? { updatable: true } : {}),
  composeProject: meta.composeProject,
  cpu,
  memory,
  recv,
  sent,
});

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
    kernel: '6.8.0-49-generic',
    cpuModel: 'QEMU Virtual CPU',
    cores: 4,
    uptimeDays: 12,
    cpu: 34,
    swing: 8,
    memory: { total: 16, used: 11.5 },
    disk: { total: 254, used: 205.7 },
    extraDisks: [{ name: '/mnt/media', total: 4000, used: 2480 }],
    network: { recv: 1.4 * MIB, sent: 0.9 * MIB },
    sensors: { 'Package id 0': 54.2, nvme0: 41.5 },
    services: [94, 0],
    updates: [3, 1],
    containers: [
      container('a71a50000001', 'immich-machine-learning', 22, 2150, 12_000, 4000, {
        image: 'ghcr.io/immich-app/immich-machine-learning:release',
        status: 'Up 12 days (healthy)',
        health: 2,
        ports: '3003',
        composeProject: 'immich',
      }),
      container('a71a50000002', 'immich-server', 7, 1330, 380_000, 210_000, {
        image: 'ghcr.io/immich-app/immich-server:release',
        status: 'Up 12 days (healthy)',
        health: 2,
        ports: '2283',
        composeProject: 'immich',
      }),
      container('a71a50000003', 'paperless', 3, 640, 18_000, 6000, {
        image: 'ghcr.io/paperless-ngx/paperless-ngx:latest',
        status: 'Up 12 days (healthy)',
        health: 2,
        ports: '8000',
        composeProject: 'paperless',
      }),
      container('a71a50000004', 'open-webui', 2, 720, 9000, 3000, {
        image: 'ghcr.io/open-webui/open-webui:main',
        status: 'Up 9 days (healthy)',
        health: 2,
        ports: '3000',
        updatable: true,
        composeProject: 'ai',
      }),
      container('a71a50000005', 'immich-postgres', 2, 410, 40_000, 52_000, {
        image: 'docker.io/tensorchord/pgvecto-rs:pg14-v0.2.0',
        status: 'Up 12 days (healthy)',
        health: 2,
        composeProject: 'immich',
      }),
      container('a71a50000006', 'pihole-unbound', 1, 120, 64_000, 58_000, {
        image: 'pihole/pihole:2025.03.0',
        status: 'Up 12 days (healthy)',
        health: 2,
        ports: '53, 8053',
        composeProject: 'dns',
      }),
      container('a71a50000007', 'swag', 1, 96, 420_000, 610_000, {
        image: 'lscr.io/linuxserver/swag:latest',
        status: 'Up 12 days',
        ports: '80, 443',
        composeProject: 'proxy',
      }),
      container('a71a50000008', 'vaultwarden', 0.4, 48, 2000, 1000, {
        image: 'vaultwarden/server:latest',
        status: 'Up 12 days (healthy)',
        health: 2,
        ports: '8080',
        composeProject: 'vault',
      }),
      container('a71a50000009', 'beszel-agent', 0.2, 18, 1000, 1000, {
        image: 'henrygd/beszel-agent:0.21.2',
        status: 'Up 12 days',
        composeProject: 'monitor',
      }),
    ],
    status: 'up',
  },
  {
    id: 'pb0dy0000000003',
    name: 'pbody',
    os: 'Ubuntu 24.04.3 LTS',
    kernel: '6.8.0-49-generic',
    cpuModel: 'QEMU Virtual CPU',
    cores: 4,
    uptimeDays: 12,
    cpu: 22,
    swing: 3,
    memory: { total: 8, used: 4.6 },
    disk: { total: 126, used: 49 },
    network: { recv: 0.4 * MIB, sent: 0.3 * MIB },
    services: [78, 0],
    containers: [
      container('b0d000000001', 'homeassistant', 9, 820, 120_000, 90_000, {
        image: 'ghcr.io/home-assistant/home-assistant:stable',
        status: 'Up 12 days (healthy)',
        health: 2,
        ports: '8123',
        composeProject: 'homeassistant',
      }),
      container('b0d000000002', 'mosquitto', 0.6, 24, 30_000, 30_000, {
        image: 'docker.io/library/eclipse-mosquitto:2',
        status: 'Up 12 days',
        ports: '1883',
        composeProject: 'homeassistant',
      }),
      container('b0d000000003', 'esphome', 0.4, 210, 4000, 2000, {
        image: 'ghcr.io/esphome/esphome:latest',
        status: 'Up 5 days',
        ports: '6052',
        composeProject: 'homeassistant',
      }),
      container('b0d000000004', 'beszel-agent', 0.2, 16, 1000, 1000, {
        image: 'henrygd/beszel-agent:0.21.2',
        status: 'Up 12 days',
        composeProject: 'monitor',
      }),
    ],
    status: 'up',
  },
  {
    id: 'whea71ey0000004',
    name: 'Wheatley',
    os: 'Debian GNU/Linux 13',
    kernel: '6.6.62-rpi-v8',
    cpuModel: 'Cortex-A72',
    cores: 4,
    uptimeDays: 63,
    cpu: 9,
    swing: 2,
    memory: { total: 3.8, used: 1.7 },
    disk: { total: 117, used: 61 },
    network: { recv: 0.2 * MIB, sent: 0.1 * MIB },
    temperature: 48,
    sensors: { cpu_thermal: 48.2, rp1_adc: 42.1 },
    containers: [
      container('c1ea00000001', 'zigbee2mqtt', 4, 160, 22_000, 18_000, {
        image: 'koenkk/zigbee2mqtt:latest',
        status: 'Up 63 days (healthy)',
        health: 2,
        ports: '8080',
        updatable: true,
        composeProject: 'zigbee',
      }),
      container('c1ea00000002', 'pihole', 1.2, 110, 40_000, 44_000, {
        image: 'pihole/pihole:2025.03.0',
        status: 'Up 63 days (healthy)',
        health: 2,
        ports: '53, 80',
        composeProject: 'dns',
      }),
      container('c1ea00000003', 'beszel-agent', 0.3, 14, 1000, 1000, {
        image: 'henrygd/beszel-agent:0.21.2',
        status: 'Up 63 days',
        composeProject: 'monitor',
      }),
    ],
    status: 'up',
  },
  {
    id: 'c0re2er00000005',
    name: 'Core-Zero',
    os: 'Debian GNU/Linux 13',
    kernel: '6.6.62-rpi-v8',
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
      container('d02e00000001', 'pihole', 2, 90, 14_000, 9000, {
        image: 'pihole/pihole:2025.03.0',
        status: 'Up 63 days (healthy)',
        health: 2,
        ports: '53, 80',
        composeProject: 'dns',
      }),
      container('d02e00000002', 'beszel-agent', 0.4, 12, 1000, 1000, {
        image: 'henrygd/beszel-agent:0.21.2',
        status: 'Up 63 days',
        composeProject: 'monitor',
      }),
    ],
    status: 'up',
  },
];

const BUSY_CONTAINERS = 60;
const BUSY_SENSORS = 24;

const busyServer = (system: DemoSystem): DemoSystem => ({
  ...system,
  sensors: {
    ...system.sensors,
    ...Object.fromEntries(
      Array.from({ length: BUSY_SENSORS }, (_, core) => [`Core ${core}`, 40 + (core % 9)]),
    ),
  },
  containers: Array.from({ length: BUSY_CONTAINERS }, (_, index) => {
    const from = system.containers[index % system.containers.length];
    const round = Math.floor(index / system.containers.length);

    return round
      ? { ...from, id: `${from.id.slice(0, -2)}${index + 10}`, name: `${from.name}-${round + 1}` }
      : from;
  }),
});

const wave = (at: number, seed: number) => {
  const step = at / MINUTE;

  return Math.sin(step * 0.21 + seed) * 0.6 + Math.sin(step * 0.057 + seed * 2) * 0.4;
};

const seedOf = (id: string) =>
  Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 17;

const pocketTime = (at: number) => new Date(at).toISOString().replace('T', ' ');

const statsAt = (system: DemoSystem, at: number) => {
  const seed = seedOf(system.id);
  const cpu = Math.max(0.5, system.cpu + system.swing * 2.5 * wave(at, seed));
  const used = system.memory.used * (1 + 0.01 * wave(at, seed + 1));
  const flow = 1 + 0.4 * wave(at, seed + 2);

  const efs = system.extraDisks?.length
    ? Object.fromEntries(
        system.extraDisks.map((disk) => [
          disk.name,
          {
            d: disk.total,
            du: disk.used,
            rb: Math.round(2 * MIB * flow),
            wb: Math.round(3 * MIB * flow),
          },
        ]),
      )
    : undefined;

  const t = system.sensors
    ? Object.fromEntries(
        Object.entries(system.sensors).map(([name, base], index) => [
          name,
          Math.round((base + 1.8 * wave(at, seed + index + 3)) * 10) / 10,
        ]),
      )
    : undefined;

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
    ...(efs ? { efs } : {}),
    ...(t ? { t } : {}),
  };
};

const containersAt = (system: DemoSystem, at: number) =>
  system.containers.map((item, index) => ({
    n: item.name,
    c: Math.max(0.1, Math.round(item.cpu * (1 + 0.2 * wave(at, index)) * 100) / 100),
    m: Math.round(item.memory * (1 + 0.03 * wave(at, index + 4))),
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

const parseFilter = (filter: string | null): Filter => {
  const parsed: Filter = {};

  for (const part of (filter ?? '').split('&&')) {
    const match = /^\s*(type|system|created)\s*(>=|=)\s*'([^']*)'\s*$/.exec(part);

    if (match?.[1] === 'type' || match?.[1] === 'system' || match?.[1] === 'created') {
      parsed[match[1]] = match[3];
    }
  }

  return parsed;
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type Clock = { now: () => number; started: number };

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

  const efs = system.extraDisks?.length
    ? Object.fromEntries(
        system.extraDisks.map((disk) => [
          disk.name,
          Math.round((disk.used / disk.total) * 1000) / 10,
        ]),
      )
    : undefined;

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
            ...(efs ? { efs } : {}),
            ...(system.services ? { sv: system.services } : {}),
            ...(system.updates ? { pu: system.updates } : {}),
          },
  };
};

const detailsRecord = (system: DemoSystem) => ({
  id: system.id,
  system: system.id,
  hostname: system.name.toLowerCase(),
  ...(system.kernel ? { kernel: system.kernel } : {}),
  cores: system.cores,
  threads: system.cores,
  cpu: system.cpuModel,
  os_name: system.os,
  arch: 'x86_64',
  memory: Math.round(system.memory.total * GIB),
});

const containerEntries = (systems: readonly DemoSystem[], clock: Clock) => {
  const updated = clock.now();

  return systems
    .filter((system) => system.status !== 'down')
    .flatMap((system) =>
      system.containers.map((item, index) => ({
        id: item.id,
        system: system.id,
        name: item.name,
        image: item.image,
        ports: item.ports,
        status: item.status,
        health: item.health,
        cpu: Math.max(0.1, Math.round(item.cpu * (1 + 0.2 * wave(updated, index)) * 100) / 100),
        memory: item.memory,
        net: item.recv + item.sent,
        ...(item.updatable ? { updatable: true } : {}),
        updated,
      })),
    );
};

const demoContainerLogs = (system: DemoSystem, item: DemoContainer, clock: Clock) => {
  const base = clock.now();
  const stamp = (offsetMs: number) => new Date(base - offsetMs).toISOString();

  return [
    `${stamp(180_000)} INFO  [${item.name}] service ready on ${system.name} (${item.image})`,
    `${stamp(120_000)} INFO  [${item.name}] health check passed (${item.status})`,
    `${stamp(45_000)} INFO  [${item.name}] processed batch in 18ms (mem ${item.memory} MB)`,
    `${stamp(5000)} INFO  [${item.name}] heartbeat ok`,
  ].join('\n');
};

const containerState = (item: DemoContainer, startedAt: string) => ({
  Status: item.status.startsWith('Exited') ? 'exited' : 'running',
  Running: !item.status.startsWith('Exited'),
  Paused: false,
  Restarting: false,
  OOMKilled: false,
  ExitCode: 0,
  StartedAt: startedAt,
  FinishedAt: '0001-01-01T00:00:00Z',
  ...(item.health > 0
    ? {
        Health: {
          Status: item.health === 3 ? 'unhealthy' : item.health === 2 ? 'healthy' : 'starting',
          FailingStreak: item.health === 3 ? 3 : 0,
        },
      }
    : {}),
});

const demoContainerInfo = (system: DemoSystem, item: DemoContainer, clock: Clock) => {
  const startedAt = new Date(clock.now() - system.uptimeDays * DAY).toISOString();

  const portList = item.ports
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  const ports = Object.fromEntries(
    portList.map((port) => [`${port}/tcp`, [{ HostIp: '0.0.0.0', HostPort: port }]]),
  );

  return JSON.stringify({
    Id: `${item.id}0000000000000000000000000000000000000000000000000000`,
    Created: startedAt,
    Name: `/${item.name}`,
    Platform: 'linux',
    RestartCount: 0,
    Image: `sha256:${item.id}abcdef1234567890`,
    State: containerState(item, startedAt),
    HostConfig: {
      NetworkMode: `${item.composeProject}_default`,
      RestartPolicy: { Name: 'unless-stopped', MaximumRetryCount: 0 },
    },
    Config: {
      Image: item.image,
      WorkingDir: '/app',
      User: '1000:1000',
      Cmd: ['start', '--host', '0.0.0.0'],
      Labels: {
        'com.docker.compose.project': item.composeProject,
        'com.docker.compose.service': item.name,
        'com.docker.compose.project.working_dir': `/srv/docker/${item.composeProject}`,
      },
    },
    Mounts: [
      {
        Type: 'bind',
        Source: `/srv/docker/${item.composeProject}/config`,
        Destination: '/config',
        Mode: 'rw',
        RW: true,
      },
    ],
    NetworkSettings: {
      Ports: ports,
      Networks: {
        [`${item.composeProject}_default`]: {
          IPAddress: '172.20.0.12',
          Gateway: '172.20.0.1',
        },
      },
    },
  });
};

const demoCollections = (
  systems: readonly DemoSystem[],
  clock: Clock,
): Record<string, (filter: Filter) => unknown[]> => {
  const reporting = () => systems.filter((system) => system.status !== 'down');

  return {
    systems: () => systems.map((system) => systemRecord(system, clock)),
    system_details: () => systems.map(detailsRecord),
    containers: ({ system: only }) =>
      containerEntries(systems, clock).filter((item) => !only || item.system === only),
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
    container_stats: ({ type = '1m', system: only, created }) => {
      const since = created ? Date.parse(created.replace(' ', 'T')) : 0;

      if (only) {
        return reporting()
          .filter((system) => system.id === only && system.containers.length)
          .flatMap((system) =>
            recordTimes(type, since, clock.now()).map((at) => ({
              system: system.id,
              type,
              created: pocketTime(at),
              stats: containersAt(system, at),
            })),
          )
          .sort((a, b) => a.created.localeCompare(b.created));
      }

      return reporting()
        .filter((system) => system.containers.length)
        .map((system) => ({
          system: system.id,
          type: '1m',
          created: pocketTime(Math.floor(clock.now() / MINUTE) * MINUTE),
          stats: containersAt(system, clock.now()),
        }))
        .filter((record) => !created || record.created >= created);
    },
  };
};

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
  systems?: DemoSystem[];
  /** Gives atlas the containers and sensors of a server that runs a lot. */
  busy?: boolean;
};

export const createDemoBeszel = ({
  now = Date.now,
  busy = false,
  systems = structuredClone([...DEMO_SYSTEMS]).map((system) =>
    busy && system.name === 'atlas' ? busyServer(system) : system,
  ),
}: DemoBeszelOptions = {}) => {
  const clock: Clock = { now, started: now() };
  const collections = demoCollections(systems, clock);
  const accepted = new Set<string>([DEMO_BESZEL.token]);
  const requests: { method: string; path: string; authorized: boolean }[] = [];
  let containerDetailsEnabled = true;

  const findDemoContainer = (url: URL) => {
    const systemId = url.searchParams.get('system');
    const containerId = url.searchParams.get('container');
    const system = systems.find((item) => item.id === systemId);
    const item = system?.containers.find((entry) => entry.id === containerId);

    return system && item ? { system, item } : undefined;
  };

  const fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      const authorized = accepted.has(request.headers.get('authorization') ?? '');

      requests.push({ method: request.method, path: `${url.pathname}${url.search}`, authorized });

      if (url.origin !== DEMO_BESZEL.url) throw new TypeError('fetch failed');

      if (request.method !== 'GET') return json(404, { message: 'Not found.' });

      if (url.pathname === `/api/collections/users/records/${DEMO_USER}`) {
        return authorized ? json(200, { id: DEMO_USER }) : json(404, { message: 'Not found.' });
      }

      if (
        url.pathname === '/api/beszel/containers/logs' ||
        url.pathname === '/api/beszel/containers/info'
      ) {
        if (!authorized) return json(401, { message: 'Unauthorized.' });

        if (!containerDetailsEnabled) return json(404, { message: 'Not found.' });

        const found = findDemoContainer(url);

        if (!found) return json(404, { message: 'Not found.' });

        return url.pathname.endsWith('/logs')
          ? json(200, { logs: demoContainerLogs(found.system, found.item, clock) })
          : json(200, { info: demoContainerInfo(found.system, found.item, clock) });
      }

      const name = /^\/api\/collections\/([a-z_]+)\/records$/.exec(url.pathname)?.[1];
      const collection = name && collections[name];

      if (!collection) return json(404, { message: 'Not found.' });

      // PocketBase reads a token it doesn't take as a guest's, whose lists are empty.
      return listPage(
        authorized ? collection(parseFilter(url.searchParams.get('filter'))) : [],
        url,
      );
    },
    { preconnect: globalThis.fetch.preconnect },
  );

  return {
    fetch,
    requests,
    credentials: DEMO_BESZEL,
    tokenExpiring: demoBeszelToken,
    revokeToken: () => accepted.clear(),
    setContainerDetails: (enabled: boolean) => {
      containerDetailsEnabled = enabled;
    },
    system: (name: string) => {
      const found = systems.find((system) => system.name === name);

      if (!found) throw new Error(`No demo system ${name}`);

      return found;
    },
    seed: async (app: Pick<Application, 'beszel'>) => {
      await app.beszel.save({ ...DEMO_BESZEL });
    },
  };
};
