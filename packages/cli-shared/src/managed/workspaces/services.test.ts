import { afterAll, afterEach, beforeAll, beforeEach, expect, it, mock, spyOn } from 'bun:test';
import { readFileSync, writeFileSync, writeSync } from 'node:fs';
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import type { NetworkInterfaceInfo } from 'node:os';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { runVm } from '@visor/cli-shared/vms/cli';
import { eventually } from '@visor/testing/eventually.fixture';
import { execa } from 'execa';

import type { DockerRun } from '../docker/run';
import { gitDir } from '../git-dir';
import type { ManagedProvider } from '../provider';
import { readRouting, saveRouting } from '../proxy/proxy';
import { fakeTraefik, routeDirectory } from '../proxy/traefik.fixture';
import { publish } from '../vms/publish';
import {
  describeWorkspace,
  foregroundPhone,
  phone,
  restart,
  start,
  status,
  stop,
} from './services';
import { prepare } from './worktree';

type ServiceSystem = NonNullable<Parameters<typeof status>[1]>;

const originalEnv = { ...process.env };

const nic = (address: string, internal = false): NetworkInterfaceInfo =>
  address.includes(':')
    ? { address, internal, family: 'IPv6', netmask: 'ffff::', mac: '', cidr: null, scopeid: 0 }
    : { address, internal, family: 'IPv4', netmask: '255.0.0.0', mac: '', cidr: null };

type Spawned = Parameters<ServiceSystem['spawn']>[0];

const fakeSystem = () => {
  const exits = new Map<number, (code: number) => void>();
  const traefik = fakeTraefik();

  const fake = {
    next: 900_000,
    running: new Set<number>(),
    ports: new Map<number, number>(),
    started: new Map<number, string>(),
    groups: new Map<number, number>(),
    silent: new Set<number>(),
    occupied: new Set<number>(),
    fail: false,
    quietStart: false,
    launched: [] as Spawned[],
    signals: [] as [number, NodeJS.Signals][],
    clock: 0,
    onSleep: () => {},
    onListenCheck: () => {},
    onSpawn: () => {},
    hold: Promise.resolve() as Promise<unknown>,
    traefik,
  };

  const listening = (port: number) =>
    fake.occupied.has(port) ||
    [...fake.ports].some(
      ([pid, assigned]) => assigned === port && fake.running.has(pid) && !fake.silent.has(pid),
    );

  const run = mock<DockerRun>(async () => ({ stdout: 'running' }));

  const system: ServiceSystem = {
    spawn: (request) => {
      if (request.command !== 'managed-fixture') return { completion: Promise.resolve(1) };

      const pid = fake.next++;

      fake.launched.push(request);
      fake.onSpawn();
      fake.ports.set(pid, Number(request.env['PORT']));

      if (fake.fail && request.log !== undefined) writeSync(request.log, 'boom');

      if (!fake.fail) fake.running.add(pid);

      if (fake.quietStart) fake.silent.add(pid);

      return {
        pid,
        completion: new Promise((resolve) => {
          exits.set(pid, resolve);
        }),
      };
    },
    kill: (pid, signal) => {
      fake.signals.push([pid, signal]);

      if (!fake.running.delete(-pid)) throw new Error('No such process');

      exits.get(-pid)?.(0);
    },
    processes: async () =>
      [...fake.running].map((pid) => ({
        pid,
        pgid: fake.groups.get(pid) ?? pid,
        started: fake.started.get(pid) ?? 'fixture-started',
      })),
    owner: async (pid) => ({
      pid,
      started:
        pid === process.pid || fake.running.has(pid)
          ? (fake.started.get(pid) ?? 'fixture-started')
          : '',
    }),
    isPortFree: async (port) => !listening(port),
    isListening: async (port) => {
      fake.onListenCheck();

      return listening(port);
    },
    interfaces: () => ({
      lo: [nic('127.0.0.1', true)],
      wifi: [nic('10.0.1.2'), nic('::2')],
      ethernet: [nic('10.0.0.2')],
    }),
    run,
    proxy: traefik.probe,
    now: () => fake.clock,
    sleep: async (ms) => {
      fake.clock += ms;
      fake.onSleep();
      await fake.hold;
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    },
  };

  return Object.assign(fake, { system, run });
};

let fake = fakeSystem();

let root: string;

let workspace: string;

const provider: ManagedProvider = {
  name: 'bookshop',
  hosts: { domain: 'example', services: { 'web-api': 'api' } },
  services: [
    { id: 'web-api', kind: 'api', dependencies: [], setupFiles: [] },
    { id: 'store-api', kind: 'api', dependencies: [], setupFiles: [] },
    { id: 'web-client', kind: 'client', dependencies: ['web-api'], setupFiles: [] },
    {
      id: 'store-client',
      kind: 'client',
      dependencies: ['web-api', 'store-api'],
      setupFiles: [],
    },
  ],
  phone: async (_workspace, service, endpoints, port) => ({
    service,
    command: 'managed-fixture',
    args: [JSON.stringify(endpoints)],
    env: { PHONE_PORT: String(port) },
  }),
  launches: (_workspace, endpoints) =>
    endpoints.map(({ service }) => ({
      service,
      command: 'managed-fixture',
      args: [],
    })),
};

let template: string;

beforeAll(async () => {
  template = await mkdtemp(join(tmpdir(), 'managed-services-template-'));
  await execa('git', ['init', '-b', 'main', template]);
  await writeFile(join(template, 'README'), 'fixture');
  await execa('git', ['add', 'README'], { cwd: template });
  await execa(
    'git',
    [
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'user.name=fixture',
      '-c',
      'user.email=fixture@example.test',
      'commit',
      '-m',
      'fixture',
    ],
    { cwd: template },
  );
});

afterAll(() => rm(template, { recursive: true, force: true }));

beforeEach(async () => {
  fake = fakeSystem();
  root = await mkdtemp(join(tmpdir(), 'managed-services-'));
  await cp(template, root, { recursive: true });
  process.env['XDG_CONFIG_HOME'] = join(root, 'config');
  workspace = '';
});

afterEach(async () => {
  if (workspace) await stop(workspace, undefined, fake.system);

  mock.restore();
  restoreEnv(originalEnv);
  await rm(root, { recursive: true, force: true });
});

it('distinguishes an unprepared workspace, installed host and recorded host', async () => {
  expect(await describeWorkspace(root)).toEqual({ mode: 'new' });

  await writeFile(join(await gitDir(root), 'managed.json'), JSON.stringify({ services: [] }));
  expect(await describeWorkspace(root)).toEqual({ mode: 'host' });
  await rm(join(await gitDir(root), 'managed.json'));

  await mkdir(join(root, 'node_modules', 'fixture'), { recursive: true });
  expect(await describeWorkspace(root)).toEqual({ mode: 'host' });
});

it('keeps a named worktree eligible for either runtime', async () => {
  await saveRouting(root, undefined, root);
  expect(await describeWorkspace(root)).toEqual({ mode: 'new' });

  await writeFile(join(await gitDir(root), 'managed-vm.json'), JSON.stringify({ folder: root }));
  expect(await describeWorkspace(root)).toEqual({ mode: 'vm' });
});

it.each(['prepare', 'start'])(
  'keeps the host first given at %s across stop/start and returns fallback ports',
  async (first) => {
    const prepared = await prepare(provider, {
      sourceRepo: root,
      root: join(root, 'trees'),
      name: 'ticket',
      branch: 'ticket',
      setupFiles: [],
      ...(first === 'prepare' ? { host: 'proj-5011' } : {}),
    });

    workspace = prepared.workspace;

    const input = { workspace, services: ['web-api'], portRange: { min: 43_100, max: 43_200 } };

    const result = await start(
      provider,
      { ...input, ...(first === 'start' ? { host: 'proj-5011' } : {}) },
      fake.system,
    );

    expect(result.services).toEqual([
      {
        service: 'web-api',
        port: expect.any(Number),
        origin: 'http://proj-5011.api.example.localhost',
      },
    ]);
    expect(await status(workspace, fake.system)).toEqual({
      running: true,
      services: result.services,
    });
    expect(await start(provider, input, fake.system)).toEqual(result);

    const files = await readdir(routeDirectory());

    expect(files).toHaveLength(1);
    expect(await readFile(join(routeDirectory(), files[0] ?? ''), 'utf8')).toContain(
      `http://host.docker.internal:${result.services[0]?.port}`,
    );
    await stop(workspace, undefined, fake.system);
    expect(await readdir(routeDirectory())).toEqual([]);
    expect(await readRouting(workspace)).toMatchObject({ host: 'proj-5011' });
    expect(await start(provider, input, fake.system)).toEqual(result);
  },
);

it('names the worktree on its first start, and uses ports with a note while Docker is down', async () => {
  workspace = root;

  const input = { workspace, services: ['web-api'], portRange: { min: 43_201, max: 43_300 } };

  fake.run.mockImplementation(async () => {
    throw new Error('Cannot connect to the Docker daemon');
  });

  const offline = await start(provider, input, fake.system);

  expect(offline.services[0]?.origin).toBe(`http://127.0.0.1:${offline.services[0]?.port}`);
  expect(offline.notes).toEqual([
    'No .localhost names, so the services use their ports: Cannot connect to the Docker daemon',
  ]);
  expect(await readRouting(workspace)).toMatchObject({ host: 'main', automatic: true });

  fake.run.mockImplementation(async () => ({ stdout: 'running' }));

  const online = await start(provider, input, fake.system);

  expect(online).toEqual({
    services: [{ service: 'web-api', port: 43_201, origin: 'http://main.api.example.localhost' }],
  });
});

it('leaves a stack serving its names alone while the proxy is down', async () => {
  workspace = root;

  const input = { workspace, services: ['web-api'], portRange: { min: 43_201, max: 43_300 } };
  const named = await start(provider, input, fake.system);

  fake.launched.length = 0;
  fake.run.mockImplementation(async () => {
    throw new Error('Cannot connect to the Docker daemon');
  });

  await expect(
    start(provider, { ...input, services: ['web-client'] }, fake.system),
  ).rejects.toThrow('Cannot connect to the Docker daemon');
  expect(fake.launched).toEqual([]);
  expect((await status(workspace, fake.system)).services).toEqual(named.services);
});

it('starts only what a new selection adds and stops only what it leaves out', async () => {
  workspace = root;

  const input = { workspace, host: 'proj-5011', portRange: { min: 43_201, max: 43_300 } };
  const first = await start(provider, { ...input, services: ['web-client'] }, fake.system);
  const kept = first.services.map(({ port }) => processOnPort(port));

  fake.launched.length = 0;

  const grown = await start(provider, { ...input, services: ['store-client'] }, fake.system);

  expect(grown.services.map(({ service }) => service).sort()).toEqual([
    'store-api',
    'store-client',
    'web-api',
  ]);
  expect(fake.launched.map(({ args }) => args[0])).toHaveLength(2);
  expect(fake.signals.map(([pid]) => -pid)).toEqual([kept[1]]);
  expect(fake.running.has(kept[0] ?? 0)).toBe(true);

  const routes = await readdir(routeDirectory());

  expect(routes.toSorted((left, right) => left.localeCompare(right))).toEqual(
    ['store-api', 'store-client', 'web-api'].map(
      (service) => `${(routes[0] ?? '').split('.')[0]}.${service}.yaml`,
    ),
  );

  expect(await stop(workspace, ['store-client'], fake.system)).toEqual({ stopped: 1 });
  expect((await status(workspace, fake.system)).services.map(({ service }) => service)).toEqual([
    'web-api',
    'store-api',
  ]);
  expect(await readdir(routeDirectory())).toHaveLength(2);

  const terminal = join(routeDirectory(), `${(await readRouting(workspace))?.key}.admin.yaml`);

  await writeFile(terminal, '# owner {"pid":1,"started":"a terminal run"}\n{}');
  expect(await stop(workspace, ['admin'], fake.system)).toEqual({ stopped: 0 });
  expect(await readFile(terminal, 'utf8')).toContain('a terminal run');
});

it('stops phone servers when a partial start stops a service, and keeps them when it only adds', async () => {
  workspace = root;

  const input = { workspace, portRange: { min: 43_201, max: 43_300 } };

  await start(provider, { ...input, services: ['web-api'] }, fake.system);

  const mobile = await phone(provider, { workspace, service: 'web-client' }, fake.system);

  await start(provider, { ...input, services: ['web-client'] }, fake.system);
  expect((await status(workspace, fake.system)).phone).toEqual([mobile]);
  await start(provider, { ...input, services: ['web-api'] }, fake.system);
  expect((await status(workspace, fake.system)).phone).toBeUndefined();
});

it('drops the services a partial start could not start from its records and leases', async () => {
  workspace = root;

  const input = { workspace, portRange: { min: 43_201, max: 43_300 } };

  await start(provider, { ...input, services: ['web-api'] }, fake.system);
  fake.fail = true;
  await expect(
    start(provider, { ...input, services: ['web-client'] }, fake.system),
  ).rejects.toThrow();
  fake.fail = false;

  const recorded = JSON.parse(await readFile(join(workspace, '.git/managed.json'), 'utf8'));

  expect(recorded.services.map(({ service }: { service: string }) => service)).toEqual(['web-api']);
});

it('starts a kept client again when an API it calls has to start again', async () => {
  workspace = root;

  const input = { workspace, services: ['web-client'], portRange: { min: 43_201, max: 43_300 } };
  const first = await start(provider, input, fake.system);
  const [api, client] = first.services.map(({ port }) => processOnPort(port));

  fake.running.delete(api ?? 0);
  fake.launched.length = 0;
  await start(provider, input, fake.system);

  expect(fake.launched).toHaveLength(2);
  expect(fake.running.has(client ?? 0)).toBe(false);
});

const listenOnceAllStarted = (count: number) => {
  const started = Promise.withResolvers<unknown>();
  const from = fake.launched.length;

  fake.quietStart = true;
  fake.hold = started.promise;
  fake.onSpawn = () => {
    if (fake.launched.length - from < count) return;

    fake.quietStart = false;
    fake.silent.clear();
    started.resolve(undefined);
  };
};

const startApi = (workspace: string) =>
  start(
    provider,
    {
      workspace,
      services: ['web-api'],
      portRange: { min: 3100, max: 3199 },
    },
    fake.system,
  );

const processOnPort = (port: number) => {
  const entry = [...fake.ports].find(
    ([pid, assigned]) => assigned === port && fake.running.has(pid),
  );

  if (!entry) throw new Error(`No fixture process on port ${port}.`);

  return entry[0];
};

it('restarts only exact selected IDs with every endpoint available to the provider', async () => {
  workspace = root;

  const other = (
    await prepare(provider, {
      sourceRepo: root,
      root: join(root, 'trees'),
      name: 'other',
      branch: 'other',
      setupFiles: [],
    })
  ).workspace;

  try {
    const initial = await start(
      provider,
      {
        workspace,
        services: ['web-client', 'store-api'],
        portRange: { min: 3100, max: 3199 },
      },
      fake.system,
    );

    const mobile = await phone(provider, { workspace, service: 'web-client' }, fake.system);
    const otherInitial = await startApi(other);
    const selected = processOnPort(3101);
    const before = new Set(fake.running);
    const planned = spyOn(provider, 'launches');

    fake.launched.length = 0;
    expect(await restart(provider, { workspace, services: ['web-client'] }, fake.system)).toEqual({
      services: initial.services.filter(({ service }) => service === 'web-client'),
    });
    expect(planned).toHaveBeenCalledTimes(1);
    expect(planned).toHaveBeenCalledWith(
      workspace,
      initial.services.map((endpoint) => expect.objectContaining(endpoint)),
    );
    expect(fake.launched).toHaveLength(1);
    expect(fake.launched[0]?.env['PORT']).toBe('3101');
    expect(fake.signals).toEqual([[-selected, 'SIGTERM']]);
    expect(fake.running.has(selected)).toBe(false);

    for (const pid of before) {
      if (pid !== selected) expect(fake.running.has(pid)).toBe(true);
    }

    expect(await status(workspace, fake.system)).toEqual({
      running: true,
      services: initial.services,
      phone: [mobile],
    });
    expect(await status(other, fake.system)).toEqual({
      running: true,
      services: otherInitial.services,
    });
  } finally {
    await stop(other, undefined, fake.system);
  }
});

it('restarts all recorded services on their existing ports and routed origins when selection is omitted', async () => {
  workspace = root;

  const { run } = fake;

  const initial = await start(
    provider,
    {
      workspace,
      services: ['web-client'],
      host: 'restart-fixture',
      portRange: { min: 3100, max: 3199 },
    },
    fake.system,
  );

  const mobile = await phone(provider, { workspace, service: 'web-client' }, fake.system);
  const phonePid = processOnPort(mobile.port);
  const servicePids = initial.services.map(({ port }) => processOnPort(port));
  const planned = spyOn(provider, 'launches');

  fake.launched.length = 0;
  run.mockClear();
  expect(await restart(provider, { workspace }, fake.system)).toEqual(initial);
  expect(run).not.toHaveBeenCalled();
  expect(planned).toHaveBeenCalledTimes(1);
  expect(planned).toHaveBeenCalledWith(
    workspace,
    initial.services.map((endpoint) => expect.objectContaining(endpoint)),
  );
  expect(fake.launched).toHaveLength(initial.services.length);
  expect(fake.signals).toEqual(servicePids.map((pid) => [-pid, 'SIGTERM']));

  for (const pid of servicePids) expect(fake.running.has(pid)).toBe(false);

  expect(fake.running.has(phonePid)).toBe(true);
  expect(await status(workspace, fake.system)).toEqual({
    running: true,
    services: initial.services,
    phone: [mobile],
  });
  expect(await readRouting(workspace)).toMatchObject({ host: 'restart-fixture' });

  const files = await readdir(routeDirectory());

  expect(files).toHaveLength(initial.services.length);

  const routes = (
    await Promise.all(files.map((name) => readFile(join(routeDirectory(), name), 'utf8')))
  ).join('\n');

  for (const endpoint of initial.services) {
    expect(routes).toContain(`http://host.docker.internal:${endpoint.port}`);
    expect(routes).toContain(new URL(endpoint.origin).hostname);
  }
});

it.each([
  { services: [] },
  { services: ['web-api', 'unknown'] },
  { services: ['web-api', 'web-client'] },
])(
  'rejects invalid or unrecorded restart selection %j before stopping anything',
  async ({ services }) => {
    workspace = root;

    const initial = await startApi(workspace);
    const before = await readFile(join(workspace, '.git/managed.json'), 'utf8');
    const running = new Set(fake.running);

    fake.launched.length = 0;
    await expect(
      restart(provider, { workspace, services: [...services] }, fake.system),
    ).rejects.toThrow();
    expect(fake.signals).toEqual([]);
    expect(fake.launched).toEqual([]);
    expect(fake.running).toEqual(running);
    expect(await readFile(join(workspace, '.git/managed.json'), 'utf8')).toBe(before);
    expect(await status(workspace, fake.system)).toEqual({
      running: true,
      services: initial.services,
    });
  },
);

it('rejects restart without recorded services instead of starting provider defaults', async () => {
  workspace = root;

  await expect(restart(provider, { workspace }, fake.system)).rejects.toThrow();
  expect(fake.signals).toEqual([]);
  expect(fake.launched).toEqual([]);
  expect(await status(workspace, fake.system)).toEqual({ running: false, services: [] });
});

it.each(['start', 'restart'] as const)(
  '%s recovers a surviving supervisor whose service port stopped listening',
  async (command) => {
    workspace = root;

    const initial = await startApi(workspace);
    const supervisor = processOnPort(3100);

    fake.silent.add(supervisor);
    expect(await status(workspace, fake.system)).toEqual({ running: false, services: [] });
    expect(fake.running.has(supervisor)).toBe(true);
    fake.launched.length = 0;

    const result =
      command === 'start'
        ? await startApi(workspace)
        : await restart(provider, { workspace, services: ['web-api'] }, fake.system);

    expect(result).toEqual(initial);
    expect(fake.signals).toEqual([[-supervisor, 'SIGTERM']]);
    expect(fake.launched).toHaveLength(1);
    expect(processOnPort(3100)).not.toBe(supervisor);
    expect(await status(workspace, fake.system)).toEqual({
      running: true,
      services: initial.services,
    });
  },
);

it.each(['dead', 'reused'] as const)(
  'restarts a %s recorded PID without signalling a process it no longer owns',
  async (ownership) => {
    workspace = root;

    const initial = await startApi(workspace);
    const previous = processOnPort(3100);

    if (ownership === 'dead') {
      fake.running.delete(previous);
    } else {
      fake.started.set(previous, 'another-process-started');
      fake.silent.add(previous);
    }

    fake.launched.length = 0;
    expect(await restart(provider, { workspace }, fake.system)).toEqual(initial);
    expect(fake.signals).toEqual([]);
    expect(fake.launched).toHaveLength(1);
    expect(fake.running.has(previous)).toBe(ownership === 'reused');
    expect(await status(workspace, fake.system)).toEqual({
      running: true,
      services: initial.services,
    });
  },
);

it('refuses an occupied selected port without killing its new owner or other services', async () => {
  workspace = root;

  const initial = await start(
    provider,
    {
      workspace,
      services: ['web-api', 'store-api'],
      portRange: { min: 3100, max: 3199 },
    },
    fake.system,
  );

  const mobile = await phone(provider, { workspace, service: 'web-client' }, fake.system);
  const previous = processOnPort(3100);
  const before = new Set(fake.running);

  fake.started.set(previous, 'unrelated-port-owner');
  fake.occupied.add(3100);
  fake.launched.length = 0;
  await expect(
    restart(provider, { workspace, services: ['web-api'] }, fake.system),
  ).rejects.toThrow('Port 3100 for web-api is still in use');
  expect(fake.signals).toEqual([]);
  expect(fake.launched).toEqual([]);
  expect(fake.running).toEqual(before);
  expect((await status(workspace, fake.system)).phone).toEqual([mobile]);

  fake.occupied.delete(3100);
  fake.running.delete(previous);
  expect(await restart(provider, { workspace, services: ['web-api'] }, fake.system)).toEqual({
    services: initial.services.filter(({ service }) => service === 'web-api'),
  });
  expect(await status(workspace, fake.system)).toEqual({
    running: true,
    services: initial.services,
    phone: [mobile],
  });
});

it('waits for a killed service to release its port before relaunching on it', async () => {
  workspace = root;

  const initial = await startApi(workspace);

  fake.occupied.add(3100);
  fake.onSleep = () => fake.occupied.delete(3100);
  fake.launched.length = 0;
  expect(await restart(provider, { workspace }, fake.system)).toEqual(initial);
  expect(fake.launched).toHaveLength(1);
  expect(await status(workspace, fake.system)).toEqual({
    running: true,
    services: initial.services,
  });
});

it('reports the restart failure when releasing its own lease also fails', async () => {
  workspace = root;

  await startApi(workspace);

  const reservationPath = join(root, 'config/visor/managed-ports.json');

  fake.occupied.add(3100);
  fake.onSleep = () => {
    fake.onSleep = () => {};

    const { reservations } = JSON.parse(readFileSync(reservationPath, 'utf8'));

    writeFileSync(
      reservationPath,
      JSON.stringify({
        reservations: [
          ...reservations,
          {
            workspace: join(root, 'config'),
            ports: [3100],
            owners: [{ pid: process.pid, started: 'fixture-started' }],
          },
        ],
      }),
    );
  };

  await expect(restart(provider, { workspace }, fake.system)).rejects.toThrow(
    'Port 3100 for web-api is still in use',
  );
});

it.each(['service', 'phone'] as const)(
  'rejects restart when another workspace has reclaimed a retained %s port',
  async (retained) => {
    workspace = root;

    const other = (
      await prepare(provider, {
        sourceRepo: root,
        root: join(root, 'trees'),
        name: 'other',
        branch: 'other',
        setupFiles: [],
      })
    ).workspace;

    try {
      await start(
        provider,
        {
          workspace,
          services: ['web-api', 'store-api'],
          portRange: { min: 3100, max: 3199 },
        },
        fake.system,
      );
      await phone(provider, { workspace, service: 'web-client' }, fake.system);
      fake.running.clear();

      const port = retained === 'service' ? 3101 : 3102;

      const acquired = await start(
        provider,
        {
          workspace: other,
          services: ['web-api'],
          portRange: { min: port, max: port },
        },
        fake.system,
      );

      const reservationPath = join(root, 'config/visor/managed-ports.json');
      const reservations = await readFile(reservationPath, 'utf8');
      const state = await readFile(join(workspace, '.git/managed.json'), 'utf8');
      const owner = processOnPort(port);

      expect(acquired.services[0]?.port).toBe(port);
      expect(JSON.parse(reservations).reservations).toEqual([
        expect.objectContaining({ workspace: other, ports: [port] }),
      ]);
      fake.launched.length = 0;
      await expect(
        restart(provider, { workspace, services: ['web-api'] }, fake.system),
      ).rejects.toThrow('reserved by another workspace');
      expect(fake.signals).toEqual([]);
      expect(fake.launched).toEqual([]);
      expect(fake.running).toEqual(new Set([owner]));
      expect(await readFile(reservationPath, 'utf8')).toBe(reservations);
      expect(await readFile(join(workspace, '.git/managed.json'), 'utf8')).toBe(state);
      expect(await status(other, fake.system)).toEqual({
        running: true,
        services: acquired.services,
      });
    } finally {
      await stop(other, undefined, fake.system);
    }
  },
);

it('records replacement lease owners before readiness while retaining the temporary CLI owner', async () => {
  workspace = root;

  const initial = await start(
    provider,
    {
      workspace,
      services: ['web-api', 'store-api'],
      portRange: { min: 3100, max: 3199 },
    },
    fake.system,
  );

  const mobile = await phone(provider, { workspace, service: 'web-client' }, fake.system);
  const phonePid = processOnPort(mobile.port);
  const previous = initial.services.map(({ port }) => processOnPort(port));
  const reservationPath = join(root, 'config/visor/managed-ports.json');
  const duringReadiness: unknown[] = [];

  fake.onListenCheck = () => {
    duringReadiness.push(JSON.parse(readFileSync(reservationPath, 'utf8')));
  };
  expect(await restart(provider, { workspace }, fake.system)).toEqual(initial);

  const replacements = initial.services.map(({ port }) => processOnPort(port));

  const owners = [...replacements, phonePid].map((pid) => ({
    pid,
    started: 'fixture-started',
  }));

  expect(replacements).not.toEqual(previous);
  expect(duringReadiness).not.toEqual([]);

  for (const reservations of duringReadiness) {
    expect(reservations).toEqual({
      reservations: [
        {
          workspace,
          ports: [3100, 3101, mobile.port],
          owners: [...owners, { pid: process.pid, started: 'fixture-started' }],
        },
      ],
    });
  }

  expect(JSON.parse(await readFile(reservationPath, 'utf8'))).toEqual({
    reservations: [{ workspace, ports: [3100, 3101, mobile.port], owners }],
  });
});

it('retains endpoints and unselected processes after a failed restart so it can be retried', async () => {
  workspace = root;

  const initial = await start(
    provider,
    {
      workspace,
      services: ['web-api', 'store-api'],
      portRange: { min: 3100, max: 3199 },
    },
    fake.system,
  );

  const mobile = await phone(provider, { workspace, service: 'web-client' }, fake.system);
  const unselected = processOnPort(3101);
  const phonePid = processOnPort(mobile.port);

  fake.fail = true;
  await expect(
    restart(provider, { workspace, services: ['web-api'] }, fake.system),
  ).rejects.toThrow();
  expect(fake.running).toEqual(new Set([unselected, phonePid]));

  const state = JSON.parse(await readFile(join(workspace, '.git/managed.json'), 'utf8'));

  const reservations = JSON.parse(
    await readFile(join(root, 'config/visor/managed-ports.json'), 'utf8'),
  );

  expect(reservations.reservations).toEqual([
    expect.objectContaining({ workspace, ports: [3100, 3101, mobile.port] }),
  ]);
  expect(state.services).toHaveLength(initial.services.length);
  expect(state.services).toEqual(
    initial.services.map((endpoint) => expect.objectContaining(endpoint)),
  );
  expect((await status(workspace, fake.system)).phone).toEqual([mobile]);

  fake.fail = false;
  fake.launched.length = 0;
  expect(await restart(provider, { workspace, services: ['web-api'] }, fake.system)).toEqual({
    services: initial.services.filter(({ service }) => service === 'web-api'),
  });
  expect(fake.launched).toHaveLength(1);
  expect(fake.running.has(unselected)).toBe(true);
  expect(fake.running.has(phonePid)).toBe(true);
  expect(await status(workspace, fake.system)).toEqual({
    running: true,
    services: initial.services,
    phone: [mobile],
  });
});

it('reconciles missing proxy routes when a selected service restarts', async () => {
  workspace = root;

  const { run } = fake;

  const initial = await start(
    provider,
    {
      workspace,
      services: ['web-api', 'store-api'],
      host: 'restart-fixture',
      portRange: { min: 3100, max: 3199 },
    },
    fake.system,
  );

  const unselected = processOnPort(3101);
  const files = await readdir(routeDirectory());
  const routePath = join(routeDirectory(), files[0] ?? '');
  const routes = await readFile(routePath, 'utf8');

  fake.traefik.unrouted = 100;
  run.mockClear();
  await expect(
    restart(provider, { workspace, services: ['web-api'] }, fake.system),
  ).rejects.toThrow("The proxy isn't serving");

  expect(run).toHaveBeenCalledWith(['restart', 'visor-managed-proxy']);
  expect(fake.running.has(unselected)).toBe(true);
  expect(await readFile(routePath, 'utf8')).toBe(routes);
  expect(await status(workspace, fake.system)).toEqual({
    running: true,
    services: initial.services,
  });

  fake.traefik.unrouted = 0;
  run.mockClear();
  expect(await restart(provider, { workspace, services: ['web-api'] }, fake.system)).toEqual({
    services: initial.services.filter(({ service }) => service === 'web-api'),
  });
  expect(run).not.toHaveBeenCalled();
});

it('stops partial launches and releases their state and ports when a later service cannot start', async () => {
  workspace = root;

  const failing: ManagedProvider = {
    ...provider,
    launches: (_workspace, endpoints) =>
      endpoints.map(({ service }, index) => ({
        service,
        command: index === 0 ? 'managed-fixture' : 'missing-executable',
        args: [],
      })),
  };

  await expect(
    start(failing, { workspace, services: ['web-api', 'store-api'] }, fake.system),
  ).rejects.toThrow('store-api did not start.');
  expect(fake.launched).toHaveLength(1);
  expect(fake.running.size).toBe(0);
  expect(await status(workspace, fake.system)).toEqual({ running: false, services: [] });
  expect(await readdir(join(workspace, '.git'))).not.toContain('managed.json');
  expect(
    JSON.parse(await readFile(join(root, 'config/visor/managed-ports.json'), 'utf8')).reservations,
  ).toEqual([]);
});

it('starts detached phone servers idempotently without changing the managed services', async () => {
  workspace = root;

  const api = await startApi(workspace);
  const before = fake.launched.length;
  const input = { workspace, service: 'web-client' };

  const [first, second] = await Promise.all([
    phone(provider, input, fake.system),
    phone(provider, input, fake.system),
  ]);

  expect(first).toEqual(second);
  expect(first).toMatchObject({
    service: 'web-client',
    port: 3101,
    urls: ['http://10.0.1.2:3101', 'http://10.0.0.2:3101'],
  });
  expect(fake.launched).toHaveLength(before + 1);
  expect(fake.launched.at(-1)).toMatchObject({
    cwd: workspace,
    env: { PORT: '3101', PHONE_PORT: '3101' },
    log: expect.any(Number),
  });
  expect(JSON.parse(fake.launched.at(-1)?.args[0] ?? '')).toEqual(api.services);
  expect(await status(workspace, fake.system)).toEqual({
    running: true,
    services: api.services,
    phone: [first],
  });
  expect(await readdir(join(workspace, '.git'))).toContain('managed-phone-web-client.log');

  const state = JSON.parse(await readFile(join(workspace, '.git/managed.json'), 'utf8'));

  expect(state.phone).toMatchObject([
    { service: 'web-client', port: 3101, pid: expect.any(Number), started: 'fixture-started' },
  ]);

  const reservations = JSON.parse(
    await readFile(join(root, 'config/visor/managed-ports.json'), 'utf8'),
  );

  expect(reservations.reservations[0].ports).toEqual([3100, 3101]);
});

it('reserves distinct phone ports across worktrees even before their ports bind', async () => {
  workspace = root;

  const other = (
    await prepare(provider, {
      sourceRepo: root,
      root: join(root, 'trees'),
      name: 'other',
      branch: 'other',
      setupFiles: [],
    })
  ).workspace;

  try {
    await startApi(workspace);
    await startApi(other);
    listenOnceAllStarted(2);

    const [first, second] = await Promise.all([
      phone(provider, { workspace, service: 'web-client' }, fake.system),
      phone(provider, { workspace: other, service: 'web-client' }, fake.system),
    ]);

    expect(first).toMatchObject({ port: expect.any(Number) });
    expect(second).toMatchObject({ port: expect.any(Number) });
    expect(first).not.toEqual(second);

    const reservations = JSON.parse(
      await readFile(join(root, 'config/visor/managed-ports.json'), 'utf8'),
    );

    const ports = reservations.reservations.flatMap((item: { ports: number[] }) => item.ports);

    expect(new Set(ports).size).toBe(4);
  } finally {
    await stop(other, undefined, fake.system);
  }
});

it('requires each live API and rejects unsupported services without starting anything', async () => {
  workspace = root;
  await expect(phone(provider, { workspace, service: 'web-client' }, fake.system)).rejects.toThrow(
    'Start web-api first.',
  );
  await startApi(workspace);
  await expect(
    phone(provider, { workspace, service: 'store-client' }, fake.system),
  ).rejects.toThrow('Start store-api first.');
  await expect(phone(provider, { workspace, service: 'web-api' }, fake.system)).rejects.toThrow(
    'does not support',
  );
  fake.running.clear();
  await expect(phone(provider, { workspace, service: 'web-client' }, fake.system)).rejects.toThrow(
    'Start web-api first.',
  );
});

it('stops phone process groups and releases all reservations', async () => {
  workspace = root;
  await startApi(workspace);
  await phone(provider, { workspace, service: 'web-client' }, fake.system);

  expect(await stop(workspace, undefined, fake.system)).toEqual({ stopped: 2 });
  expect(fake.running.size).toBe(0);
  expect(await status(workspace, fake.system)).toEqual({ running: false, services: [] });
  expect(
    JSON.parse(await readFile(join(root, 'config/visor/managed-ports.json'), 'utf8')).reservations,
  ).toEqual([]);
});

it('omits dead phone servers and restarts them without stopping the APIs', async () => {
  workspace = root;

  const api = await startApi(workspace);

  await phone(provider, { workspace, service: 'web-client' }, fake.system);

  const state = JSON.parse(await readFile(join(workspace, '.git/managed.json'), 'utf8'));

  fake.running.delete(state.phone[0].pid);
  expect(await status(workspace, fake.system)).toEqual({ running: true, services: api.services });
  expect(await phone(provider, { workspace, service: 'web-client' }, fake.system)).toMatchObject({
    port: 3101,
  });
});

it('cleans up failed phone launches without stopping APIs or losing their reservation', async () => {
  workspace = root;

  const api = await startApi(workspace);

  fake.fail = true;
  await expect(phone(provider, { workspace, service: 'web-client' }, fake.system)).rejects.toThrow(
    'exited before it was ready',
  );
  expect(await status(workspace, fake.system)).toEqual({ running: true, services: api.services });

  const reservations = JSON.parse(
    await readFile(join(root, 'config/visor/managed-ports.json'), 'utf8'),
  );

  expect(reservations.reservations[0].ports).toEqual([3100]);
});

it('runs a foreground phone until Ctrl-C, releasing only its port and process', async () => {
  workspace = root;

  const api = await startApi(workspace);
  const listeners = process.listeners('SIGINT');
  const running = foregroundPhone(provider, { workspace, service: 'web-client' }, fake.system);

  await eventually(async () => (await status(workspace, fake.system)).phone?.length, {
    message: 'Timed out waiting for the phone to show in the status.',
  });

  expect((await status(workspace, fake.system)).phone).toHaveLength(1);

  await eventually(
    async () => !(await readdir(join(workspace, '.git'))).includes('managed.json.lock'),
    { message: 'Timed out waiting for readiness to release the startup lock.' },
  );

  expect(fake.launched.at(-1)?.log).toBeUndefined();
  process.listeners('SIGINT').find((listener) => !listeners.includes(listener))!('SIGINT');
  expect(await running).toBe(0);
  expect(await status(workspace, fake.system)).toEqual({ running: true, services: api.services });
});

it('stop leaves a group alone once its recorded leader has exited, since its ID may be reused', async () => {
  workspace = root;
  await startApi(workspace);
  await phone(provider, { workspace, service: 'web-client' }, fake.system);

  const supervisors = [...fake.running];

  const others = supervisors.map((supervisor) => {
    const other = fake.next++;

    fake.running.add(other);
    fake.groups.set(other, supervisor);
    fake.running.delete(supervisor);

    return other;
  });

  await stop(workspace, undefined, fake.system);
  expect(await status(workspace, fake.system)).toEqual({ running: false, services: [] });
  expect(fake.signals).toEqual([]);

  for (const other of others) expect(fake.running.has(other)).toBe(true);
});

it('waits for owned children after their service supervisor exits', async () => {
  workspace = root;
  await start(
    provider,
    {
      workspace,
      services: ['web-api'],
      portRange: { min: 3100, max: 3199 },
    },
    fake.system,
  );

  const supervisor = processOnPort(3100);
  const child = fake.next++;
  const whileWaiting: unknown[] = [];

  fake.running.add(child);
  fake.groups.set(child, supervisor);
  fake.onSleep = () => {
    whileWaiting.push({
      supervisor: fake.running.has(supervisor),
      services: JSON.parse(readFileSync(join(workspace, '.git', 'managed.json'), 'utf8')).services
        .length,
    });
    fake.running.delete(child);
  };

  await stop(workspace, undefined, fake.system);
  expect(whileWaiting).toEqual([{ supervisor: false, services: 1 }]);
  expect(fake.signals).toEqual([[-supervisor, 'SIGTERM']]);
  await expect(readFile(join(workspace, '.git', 'managed.json'), 'utf8')).rejects.toThrow();
});

const reservationsFile = () => join(root, 'config', 'visor', 'managed-ports.json');

const reservations = async () =>
  JSON.parse(await readFile(reservationsFile(), 'utf8')).reservations;

const reserveAhead = async (entries: object[]) => {
  await mkdir(join(root, 'config', 'visor'), { recursive: true });
  await writeFile(reservationsFile(), JSON.stringify({ reservations: entries }));
};

it('gives worktrees starting together different ports before either listens, and releases them on stop', async () => {
  workspace = root;

  const other = (
    await prepare(provider, {
      sourceRepo: root,
      root: join(root, 'trees'),
      name: 'other',
      branch: 'other',
      setupFiles: [],
    })
  ).workspace;

  listenOnceAllStarted(2);

  try {
    const [first, second] = await Promise.all([startApi(workspace), startApi(other)]);
    const ports = [first.services[0]?.port, second.services[0]?.port];

    expect(ports[0]).not.toBe(ports[1]);

    await stop(workspace, undefined, fake.system);
    expect(await reservations()).toEqual([
      expect.objectContaining({ workspace: other, ports: [ports[1]] }),
    ]);
  } finally {
    await stop(other, undefined, fake.system);
  }
});

it('skips a port another worktree reserved before anything listens on it', async () => {
  workspace = root;

  const elsewhere = join(root, 'elsewhere');

  await mkdir(elsewhere);
  await reserveAhead([
    {
      workspace: elsewhere,
      ports: [3100],
      owners: [{ pid: process.pid, started: 'fixture-started' }],
    },
  ]);

  expect((await startApi(workspace)).services[0]?.port).toBe(3101);
});

it('treats reservations of removed worktrees and exited owners as stale', async () => {
  workspace = root;

  const elsewhere = join(root, 'elsewhere');

  await mkdir(elsewhere);
  await reserveAhead([
    {
      workspace: join(root, 'gone'),
      ports: [3100],
      owners: [{ pid: process.pid, started: 'fixture-started' }],
    },
    {
      workspace: elsewhere,
      ports: [3101],
      owners: [{ pid: process.pid, started: 'Thu Jan  1 00:00:00 1970' }],
    },
  ]);

  const started = await start(
    provider,
    { workspace, services: ['web-client'], portRange: { min: 3100, max: 3199 } },
    fake.system,
  );

  expect(started.services.map(({ port }) => port)).toEqual([3100, 3101]);
  expect(await reservations()).toEqual([
    expect.objectContaining({ workspace, ports: [3100, 3101] }),
  ]);
});

const ownVm = async (ssh: string) => {
  workspace = await realpath(root);

  const calls = join(root, 'calls');
  const listed = join(root, 'listed-ports');

  await mkdir(join(root, 'bin'));

  for (const [name, answer] of [
    [
      'devvm',
      `case "$1" in
  ls) printf '{"vms":[{"name":"vm","folder":"%s","status":"Running"}]}' '${workspace}' ;;
  secret) echo '{"secrets":[]}' ;;
  ports)
    [ "$2" = add ] && printf ',%s' "$3" >> '${listed}'
    [ "$2" = --json ] && printf '{"ports":"none%s"}' "$(cat '${listed}' 2>/dev/null)" ;;
esac`,
    ],
    ['ssh', ssh],
  ] as const) {
    await writeFile(
      join(root, 'bin', name),
      `#!/bin/sh\necho "${name} $*" >> '${calls}'\n${answer}\nexit 0\n`,
    );
    await chmod(join(root, 'bin', name), 0o755);
  }

  spyOn(Bun, 'which').mockImplementation((command) => join(root, 'bin', command));
  await writeFile(
    join(await gitDir(workspace), 'managed-vm.json'),
    JSON.stringify({ folder: workspace }),
  );

  return calls;
};

it("serves a VM plan's databases at ports of their own, and gives them to its services and notes", async () => {
  const calls = await ownVm('cat >/dev/null &');
  const spawn = fake.system.spawn;
  const requests: string[] = [];

  fake.system.spawn = (request) => {
    requests.push(request.args.at(-1) ?? '');

    return spawn({ ...request, command: 'managed-fixture' });
  };

  const planned: ManagedProvider = {
    ...provider,
    vm: () => ({
      layers: [],
      memory: 8,
      hosts: [],
      env: { STACK: 'shop' },
      ports: ['auth'],
      support: (ports) => ['start-stack', JSON.stringify(ports)],
      initialize: [],
      notes: ({ auth }) => [`Accounts are at ${auth}.`],
      launches: (endpoints, { auth }) =>
        endpoints.map(({ service }) => ({
          service,
          command: 'serve',
          args: [],
          env: { AUTH_PORT: String(auth) },
        })),
    }),
  };

  const range = { min: 3100, max: 3199 };

  const started = await start(
    planned,
    { workspace, services: ['web-api'], portRange: range },
    fake.system,
  );

  expect(started.notes).toEqual(['Accounts are at 3101.']);
  expect(requests[0]).toContain('"STACK=shop","AUTH_PORT=3101","PORT=3100","serve"');
  expect(await reservations()).toEqual([
    expect.objectContaining({ workspace, ports: [3100, 3101] }),
  ]);

  await start(
    planned,
    { workspace, services: ['web-api', 'store-api'], portRange: range },
    fake.system,
  );

  await stop(workspace, undefined, fake.system);

  const log = await readFile(calls, 'utf8');

  expect(requests[1]).toContain('"AUTH_PORT=3101","PORT=3102"');
  expect(log.match(/start-stack/g)).toHaveLength(1);
  expect(log.match(/ports (?:add|rm) \S+/g)).toEqual([
    'ports add 3101,3100',
    'ports add 3102',
    'ports rm 3100,3102,3101',
  ]);
});

const addTree = async (name: string, repository = root) => {
  const tree = join(await realpath(repository), '.worktrees', name);

  await execa('git', ['worktree', 'add', '-q', '-b', name, tree], { cwd: repository });

  return tree;
};

const written = async (name: string) =>
  (await readFile(join(root, name), 'utf8').catch(() => '')).split('\n').filter(Boolean);

const copyInVm = async () => {
  await saveRouting(root);
  await writeFile(join(root, '.git', 'managed-inside-vm'), '');

  return [await addTree('AP-1-cart'), await addTree('AP-2-login')] as const;
};

it("shares one set of databases between a VM's worktrees, which each have their own ports and names", async () => {
  const [cart, login] = await copyInVm();
  const copy = await realpath(root);
  const portRange = { min: 3100, max: 3102 };
  const spawn = fake.system.spawn;
  const auths: unknown[] = [];

  fake.system.spawn = (request) => {
    auths.push(request.env['DB_PORT']);

    return spawn(request);
  };

  const shared: ManagedProvider = {
    ...provider,
    vm: () => ({
      layers: [],
      memory: 8,
      hosts: [],
      ports: ['db'],
      support: ({ db }) => ['sh', '-c', `echo "support ${db} $PWD" >> '${join(copy, 'log')}'`],
      refresh: ['sh', '-c', `echo "refresh $PWD" >> '${join(copy, 'log')}'`],
      initialize: ['false'],
      launches: (endpoints, { db }) =>
        endpoints.map(({ service }) => ({
          service,
          command: 'managed-fixture',
          args: [],
          env: { DB_PORT: String(db) },
        })),
    }),
  };

  const run = (tree: string) =>
    start(shared, { workspace: tree, services: ['web-api'], portRange }, fake.system);

  const first = await run(cart);

  expect(await written('log')).toEqual([`support 3101 ${copy}`, `refresh ${copy}`]);
  fake.occupied.add(3101);

  const second = await run(login);

  expect([first, second].flatMap(({ services }) => services)).toEqual([
    { service: 'web-api', port: 3100, origin: 'http://ap-1-vm.api.example.localhost' },
    { service: 'web-api', port: 3102, origin: 'http://ap-2-vm.api.example.localhost' },
  ]);
  await expect(run(await addTree('AP-3-search'))).rejects.toThrow('No free port left in 3100–3102');

  await stop(cart, undefined, fake.system);
  expect(await status(login, fake.system)).toMatchObject({ running: true });
  await run(cart);
  expect(await written('log')).toHaveLength(2);
  expect(auths).toEqual(['3101', '3101', '3101']);

  await stop(cart, undefined, fake.system);
  await stop(login, undefined, fake.system);
  fake.occupied.clear();

  await run(cart);
  expect((await written('log')).slice(2)).toEqual([`support 3101 ${copy}`, `refresh ${copy}`]);
  await stop(cart, undefined, fake.system);
});

const vmWithCopy = async () => {
  const calls = await ownVm('');
  const inside = join(root, 'inside');

  await execa('git', ['clone', '-q', workspace, inside]);
  await writeFile(
    join(root, 'bin', 'ssh'),
    [
      '#!/bin/sh',
      'for remote; do :; done',
      `remote=$(printf '%s' "$remote" | sed 's#${workspace}#${await realpath(inside)}#g')`,
      String.raw`exec bash -c "setsid() { [ \"\$1\" = -- ] && shift; \"\$@\"; }; export -f setsid; $remote"`,
      '',
    ].join('\n'),
  );

  const says = async (tree: string, host: string, services: object[]) => {
    const directory = await gitDir(tree);

    await writeFile(join(directory, 'managed-routing.json'), JSON.stringify({ host }));
    await writeFile(join(directory, 'managed.json'), JSON.stringify({ services }));
  };

  return { calls, inside, says };
};

const hostsServed = async () =>
  (
    await Promise.all(
      (await readdir(routeDirectory())).map((name) =>
        readFile(join(routeDirectory(), name), 'utf8'),
      ),
    )
  )
    .flatMap((text) => /Host\(`([^`]+)`\)/.exec(text)?.[1] ?? [])
    .sort();

it('takes the names of a VM whose project’s own name ends in a number', async () => {
  const { inside, says } = await vmWithCopy();
  const served = { service: 'web-api', port: 3962 };
  const cart = await addTree('AP-1-cart', inside);
  const names = [{ workspace: inside, repo: basename(workspace).toLowerCase(), host: 'main' }];

  await mkdir(dirname(sharedStatePath('managed-names.json')), { recursive: true });
  await writeFile(sharedStatePath('managed-names.json'), JSON.stringify({ names }));
  await says(cart, 'ap-1-main-2', [served]);

  const open = () =>
    publish(provider, { workspace, portRange: { min: 3961, max: 4000 } }, fake.system);

  expect(await open()).toEqual({
    services: [{ ...served, origin: 'http://ap-1-main-2.api.example.localhost' }],
  });

  await says(cart, 'ap-1-vm', [served]);
  await expect(open()).rejects.toThrow("isn't one of its own");
});

it('gives every worktree in a VM names here, checks them, and takes them away with the VM', async () => {
  const { calls, inside, says } = await vmWithCopy();
  const portRange = { min: 3961, max: 4000 };
  const served = { service: 'web-api', port: 3961, origin: 'http://someone-else.localhost' };
  const cart = await addTree('AP-1-cart', inside);
  const login = await addTree('AP-2-login', inside);
  const open = () => publish(provider, { workspace, portRange }, fake.system);

  await says(inside, 'whatever', [served]);
  await says(cart, 'ap-1-vm', [{ ...served, port: 3962 }]);
  await says(login, 'ap-2-vm', [{ ...served, port: 3963 }]);

  expect(await open()).toEqual({
    services: [
      { service: 'web-api', port: 3961, origin: 'http://main.api.example.localhost' },
      { service: 'web-api', port: 3962, origin: 'http://ap-1-vm.api.example.localhost' },
      { service: 'web-api', port: 3963, origin: 'http://ap-2-vm.api.example.localhost' },
    ],
  });

  const all = ['ap-1-vm', 'ap-2-vm', 'main'].map((name) => `${name}.api.example.localhost`);

  expect(await hostsServed()).toEqual(all);

  await says(login, 'ap-2-vm', [{ ...served, service: '../../elsewhere' }]);
  await expect(open()).rejects.toThrow();
  await says(login, 'main', [{ ...served, port: 5432 }]);
  await expect(open()).rejects.toThrow('asked for ports outside 3961–4000: 5432.');
  await says(login, 'not a name', [served]);
  await expect(open()).rejects.toThrow();
  expect(await hostsServed()).toEqual(all);

  await says(login, 'main', [{ ...served, port: 3963 }]);
  await expect(open()).rejects.toThrow("the name main, which isn't one of its own");
  expect(await hostsServed()).toEqual(all);

  await says(login, 'ap-2-vm', [{ ...served, port: 3963 }]);
  await open();
  await says(cart, 'ap-1-vm', []);
  await open();
  expect(await hostsServed()).toEqual([
    'ap-2-vm.api.example.localhost',
    'main.api.example.localhost',
  ]);

  expect(await runVm(['remove', JSON.stringify({ folder: workspace })])).toBe(0);
  expect(await readFile(calls, 'utf8')).toContain('devvm rm');
  expect(await hostsServed()).toEqual([]);
});
