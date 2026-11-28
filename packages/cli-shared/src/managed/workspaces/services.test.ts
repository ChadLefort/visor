import { afterEach, beforeEach, expect, it, mock, setSystemTime, spyOn } from 'bun:test';
import type { SpawnOptions } from 'node:child_process';
import type { EventEmitter as Emitter } from 'node:events';

import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { eventually } from '@visor/testing/eventually.fixture';

import type { ContainerRun } from '../containers/run';
import type { ManagedProvider } from '../provider';

const originalEnv = { ...process.env };

// The proxy check asks Traefik over HTTP; tests answer for it without touching port 80.
const traefik = { unrouted: 0 };
const actualHttp = { ...(await import('node:http')) };
const actualTimers = { ...(await import('node:timers/promises')) };

// While set, waits end on the next turn: a proxy that never serves is asked its 60 times at once,
// rather than a quarter second apart.
const waits = { instant: false };

await mock.module('node:timers/promises', () => ({
  ...actualTimers,
  setTimeout: <T>(delay?: number, value?: T) =>
    waits.instant
      ? new Promise<T | undefined>((resolve) => setImmediate(() => resolve(value)))
      : actualTimers.setTimeout(delay, value),
}));

const processes = {
  next: 900_000,
  running: new Set<number>(),
  children: new Map<number, Emitter>(),
  ports: new Map<number, number>(),
  started: new Map<number, string>(),
  groups: new Map<number, number>(),
  silent: new Set<number>(),
  occupied: new Set<number>(),
  fail: false,
};

const launches = mock<(command: string, args: string[], options: SpawnOptions) => void>();
const connections = mock<(port: number) => void>();
const portChecks = mock<(port: number) => void>();
const actualChildProcess = { ...(await import('node:child_process')) };
const actualExeca = { ...(await import('execa')) };

const actualOs = { ...(await import('node:os')) };

await mock.module('node:os', () => ({
  ...actualOs,
  networkInterfaces: () => ({
    lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    wifi: [
      { family: 'IPv4', address: '10.0.1.2', internal: false },
      { family: 'IPv6', address: '::2', internal: false },
    ],
    ethernet: [{ family: 'IPv4', address: '10.0.0.2', internal: false }],
  }),
}));

await mock.module('node:http', async () => {
  const { EventEmitter: Emitter } = await import('node:events');

  return {
    ...actualHttp,
    get: (_options: unknown, respond: (response: unknown) => void) => {
      const routed = traefik.unrouted <= 0;

      const response = Object.assign(new Emitter(), {
        setEncoding: () => {},
        statusCode: 200,
      });

      traefik.unrouted -= 1;
      queueMicrotask(async () => {
        const files = await readdir(proxyDirectory());

        const configs = await Promise.all(
          files
            .filter((name) => name.endsWith('.yaml'))
            .map(async (name) => JSON.parse(await readFile(join(proxyDirectory(), name), 'utf8'))),
        );

        const routers = Object.fromEntries(
          configs.flatMap((config) =>
            Object.entries(config.http.routers).map(([name, router]) => [
              `${name}@file`,
              { ...(router as object), status: 'enabled' },
            ]),
          ),
        );

        const services = Object.fromEntries(
          configs.flatMap((config) =>
            Object.entries(config.http.services).map(([name, service]) => [
              `${name}@file`,
              { ...(service as object), status: 'enabled' },
            ]),
          ),
        );

        respond(response);
        response.emit('data', JSON.stringify({ routers: routed ? routers : {}, services }));
        response.emit('end');
      });

      return new Emitter();
    },
  };
});
await mock.module('node:child_process', async () => {
  const actual = actualChildProcess;

  return {
    ...actual,
    spawn: (command: string, args: string[], options: SpawnOptions) => {
      if (command !== 'managed-fixture') return actual.spawn(command, args, options);

      const pid = processes.next++;

      launches(command, args, options);

      if (!processes.fail) processes.running.add(pid);

      processes.ports.set(pid, Number(options.env?.['PORT']));

      const child = Object.assign(new EventEmitter(), { pid, unref: () => {} });

      processes.children.set(pid, child);

      return child;
    },
  };
});
await mock.module('execa', async () => {
  const actual = actualExeca;

  return {
    ...actual,
    execa: (command: string, args: string[], options: Options) => {
      if (command !== 'ps') return actual.execa(command, args, options);

      if (args[0] === '-axo')
        return Promise.resolve({
          stdout: [...processes.running]
            .map(
              (pid) =>
                `${pid} ${processes.groups.get(pid) ?? pid} S ${processes.started.get(pid) ?? 'fixture-started'}`,
            )
            .join('\n'),
          exitCode: 0,
        });

      const running =
        Number(args.at(-1)) === process.pid || processes.running.has(Number(args.at(-1)));

      return Promise.resolve({
        stdout: running ? (processes.started.get(Number(args.at(-1))) ?? 'fixture-started') : '',
        exitCode: running ? 0 : 1,
      });
    },
  };
});

const portListening = (port: number) =>
  processes.occupied.has(port) ||
  [...processes.ports].some(
    ([pid, assigned]) =>
      assigned === port && processes.running.has(pid) && !processes.silent.has(pid),
  );

await mock.module('@visor/cli-shared/utils/ports', () => ({
  isPortFree: async (port: number) => {
    const free = !portListening(port);

    portChecks(port);

    return free;
  },
  isListening: async (port: number) => {
    connections(port);

    return portListening(port);
  },
}));

const { EventEmitter } = await import('node:events');
const { readFileSync, writeFileSync } = await import('node:fs');
const { mkdir, mkdtemp, readdir, readFile, rm, writeFile } = await import('node:fs/promises');
const { join } = await import('node:path');

import type { Options } from 'execa';

const { execa } = await import('execa');
const { proxyDirectory, readRouting, saveRouting } = await import('../proxy/proxy');

const { describeWorkspace, foregroundPhone, phone, restart, start, status, stop } =
  await import('./services');

const { gitDir } = await import('../git-dir');

const { prepare } = await import('./worktree');
const { runManagedCommand } = await import('../cli');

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

beforeEach(async () => {
  launches.mockClear();
  connections.mockReset();
  portChecks.mockReset();
  traefik.unrouted = 0;
  processes.running.clear();
  processes.children.clear();
  processes.ports.clear();
  processes.started.clear();
  processes.groups.clear();
  processes.silent.clear();
  processes.occupied.clear();
  processes.fail = false;
  spyOn(process, 'kill').mockImplementation((pid) => {
    if (!processes.running.delete(-pid)) throw new Error('Unexpected process');

    processes.children.get(-pid)?.emit('exit', null, 'SIGTERM');

    return true;
  });
  root = await mkdtemp(join(actualOs.tmpdir(), 'managed-services-'));
  process.env['XDG_CONFIG_HOME'] = join(root, 'config');
  await execa('git', ['init', '-b', 'main', root]);
  await execa('git', ['config', 'core.hooksPath', '/dev/null'], { cwd: root });
  await writeFile(join(root, 'README'), 'fixture');
  await execa('git', ['add', 'README'], { cwd: root });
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
    {
      cwd: root,
    },
  );
  workspace = '';
});

afterEach(async () => {
  if (workspace) await stop(workspace);

  mock.restore();
  setSystemTime();
  restoreEnv(originalEnv);
  await rm(root, { recursive: true, force: true });
});

it('distinguishes an unprepared workspace, installed host and recorded host', async () => {
  expect(await describeWorkspace(root)).toEqual({ mode: 'new', managed: false });

  await mkdir(join(root, 'node_modules', 'fixture'), { recursive: true });
  expect(await describeWorkspace(root)).toEqual({ mode: 'host', managed: false });

  await writeFile(join(await gitDir(root), 'managed.json'), JSON.stringify({ services: [] }));
  expect(await describeWorkspace(root)).toEqual({ mode: 'host', managed: true });
});

it('keeps routing-only preparation eligible for either runtime', async () => {
  await saveRouting(root, undefined, root);
  expect(await describeWorkspace(root)).toEqual({ mode: 'new', managed: true });

  await writeFile(join(await gitDir(root), 'managed-container.json'), '{}');
  expect(await describeWorkspace(root)).toEqual({ mode: 'container', managed: true });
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

    const run = mock<ContainerRun>(async () => ({ stdout: 'running', exitCode: 0 }));
    const input = { workspace, services: ['web-api'], portRange: { min: 43100, max: 43200 } };

    const result = await start(
      provider,
      { ...input, ...(first === 'start' ? { host: 'proj-5011' } : {}) },
      run,
    );

    expect(result.services).toEqual([
      {
        service: 'web-api',
        port: expect.any(Number),
        origin: 'http://proj-5011.api.example.localhost',
      },
    ]);
    expect(await status(workspace)).toEqual({ running: true, services: result.services });
    expect(await start(provider, input, run)).toEqual(result);

    const files = await readdir(proxyDirectory());

    expect(files).toHaveLength(1);
    expect(await readFile(join(proxyDirectory(), files[0] ?? ''), 'utf8')).toContain(
      `http://host.docker.internal:${result.services[0]?.port}`,
    );
    await stop(workspace);
    expect(await readdir(proxyDirectory())).toEqual([]);
    expect(await readRouting(workspace)).toMatchObject({ host: 'proj-5011' });
    expect(await start(provider, input, run)).toEqual(result);
  },
);

it('keeps no-host launches on loopback without invoking Docker', async () => {
  workspace = root;

  const run = mock<ContainerRun>();

  const result = await start(
    provider,
    { workspace, services: ['web-api'], portRange: { min: 43201, max: 43300 } },
    run,
  );

  expect(result.services[0]?.origin).toBe(`http://127.0.0.1:${result.services[0]?.port}`);
  expect(run).not.toHaveBeenCalled();
});

const startApi = (workspace: string) =>
  start(provider, {
    workspace,
    services: ['web-api'],
    portRange: { min: 3100, max: 3199 },
  });

const processOnPort = (port: number) => {
  const entry = [...processes.ports].find(
    ([pid, assigned]) => assigned === port && processes.running.has(pid),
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
    const initial = await start(provider, {
      workspace,
      services: ['web-client', 'store-api'],
      portRange: { min: 3100, max: 3199 },
    });

    const mobile = await phone(provider, { workspace, service: 'web-client' });
    const otherInitial = await startApi(other);
    const selected = processOnPort(3101);
    const before = new Set(processes.running);
    const planned = spyOn(provider, 'launches');

    launches.mockClear();
    expect(await restart(provider, { workspace, services: ['web-client'] })).toEqual({
      services: initial.services.filter(({ service }) => service === 'web-client'),
    });
    expect(planned).toHaveBeenCalledTimes(1);
    expect(planned).toHaveBeenCalledWith(
      workspace,
      initial.services.map((endpoint) => expect.objectContaining(endpoint)),
    );
    expect(launches).toHaveBeenCalledTimes(1);
    expect(launches.mock.calls[0]?.[2].env?.['PORT']).toBe('3101');
    expect(process.kill).toHaveBeenCalledTimes(1);
    expect(process.kill).toHaveBeenCalledWith(-selected, 'SIGTERM');
    expect(processes.running.has(selected)).toBe(false);

    for (const pid of before) {
      if (pid !== selected) expect(processes.running.has(pid)).toBe(true);
    }

    expect(await status(workspace)).toEqual({
      running: true,
      services: initial.services,
      phone: [mobile],
    });
    expect(await status(other)).toEqual({ running: true, services: otherInitial.services });
  } finally {
    await stop(other);
  }
});

it('restarts all recorded services on their existing ports and routed origins when selection is omitted', async () => {
  workspace = root;

  const run = mock<ContainerRun>(async () => ({ stdout: 'running', exitCode: 0 }));

  const initial = await start(
    provider,
    {
      workspace,
      services: ['web-client'],
      host: 'restart-fixture',
      portRange: { min: 3100, max: 3199 },
    },
    run,
  );

  const mobile = await phone(provider, { workspace, service: 'web-client' });
  const phonePid = processOnPort(mobile.port);
  const servicePids = initial.services.map(({ port }) => processOnPort(port));
  const planned = spyOn(provider, 'launches');

  launches.mockClear();
  run.mockClear();
  expect(await restart(provider, { workspace }, run)).toEqual(initial);
  expect(run).not.toHaveBeenCalled();
  expect(planned).toHaveBeenCalledTimes(1);
  expect(planned).toHaveBeenCalledWith(
    workspace,
    initial.services.map((endpoint) => expect.objectContaining(endpoint)),
  );
  expect(launches).toHaveBeenCalledTimes(initial.services.length);
  expect(process.kill).toHaveBeenCalledTimes(servicePids.length);

  for (const pid of servicePids) {
    expect(process.kill).toHaveBeenCalledWith(-pid, 'SIGTERM');
    expect(processes.running.has(pid)).toBe(false);
  }

  expect(processes.running.has(phonePid)).toBe(true);
  expect(await status(workspace)).toEqual({
    running: true,
    services: initial.services,
    phone: [mobile],
  });
  expect(await readRouting(workspace)).toMatchObject({ host: 'restart-fixture' });

  const files = await readdir(proxyDirectory());

  expect(files).toHaveLength(1);

  const routes = await readFile(join(proxyDirectory(), files[0] ?? ''), 'utf8');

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
    const running = new Set(processes.running);

    launches.mockClear();
    await expect(restart(provider, { workspace, services: [...services] })).rejects.toThrow();
    expect(process.kill).not.toHaveBeenCalled();
    expect(launches).not.toHaveBeenCalled();
    expect(processes.running).toEqual(running);
    expect(await readFile(join(workspace, '.git/managed.json'), 'utf8')).toBe(before);
    expect(await status(workspace)).toEqual({ running: true, services: initial.services });
  },
);

it('rejects restart without recorded services instead of starting provider defaults', async () => {
  workspace = root;

  await expect(restart(provider, { workspace })).rejects.toThrow();
  expect(process.kill).not.toHaveBeenCalled();
  expect(launches).not.toHaveBeenCalled();
  expect(await status(workspace)).toEqual({ running: false, services: [] });
});

it.each(['start', 'restart'] as const)(
  '%s recovers a surviving supervisor whose service port stopped listening',
  async (command) => {
    workspace = root;

    const initial = await startApi(workspace);
    const supervisor = processOnPort(3100);

    processes.silent.add(supervisor);
    expect(await status(workspace)).toEqual({ running: false, services: [] });
    expect(processes.running.has(supervisor)).toBe(true);
    launches.mockClear();

    const result =
      command === 'start'
        ? await startApi(workspace)
        : await restart(provider, { workspace, services: ['web-api'] });

    expect(result).toEqual(initial);
    expect(process.kill).toHaveBeenCalledTimes(1);
    expect(process.kill).toHaveBeenCalledWith(-supervisor, 'SIGTERM');
    expect(launches).toHaveBeenCalledTimes(1);
    expect(processOnPort(3100)).not.toBe(supervisor);
    expect(await status(workspace)).toEqual({ running: true, services: initial.services });
  },
);

it.each(['dead', 'reused'] as const)(
  'restarts a %s recorded PID without signalling a process it no longer owns',
  async (ownership) => {
    workspace = root;

    const initial = await startApi(workspace);
    const previous = processOnPort(3100);

    if (ownership === 'dead') {
      processes.running.delete(previous);
    } else {
      processes.started.set(previous, 'another-process-started');
      processes.silent.add(previous);
    }

    launches.mockClear();
    expect(await restart(provider, { workspace })).toEqual(initial);
    expect(process.kill).not.toHaveBeenCalled();
    expect(launches).toHaveBeenCalledTimes(1);
    expect(processes.running.has(previous)).toBe(ownership === 'reused');
    expect(await status(workspace)).toEqual({ running: true, services: initial.services });
  },
);

it('refuses an occupied selected port without killing its new owner or other services', async () => {
  workspace = root;

  const initial = await start(provider, {
    workspace,
    services: ['web-api', 'store-api'],
    portRange: { min: 3100, max: 3199 },
  });

  const mobile = await phone(provider, { workspace, service: 'web-client' });
  const previous = processOnPort(3100);
  const before = new Set(processes.running);

  processes.started.set(previous, 'unrelated-port-owner');
  processes.occupied.add(3100);
  launches.mockClear();
  portChecks.mockImplementation(() => setSystemTime(new Date(Date.now() + 3_000)));
  await expect(restart(provider, { workspace, services: ['web-api'] })).rejects.toThrow(
    'Port 3100 for web-api is still in use',
  );
  expect(process.kill).not.toHaveBeenCalled();
  expect(launches).not.toHaveBeenCalled();
  expect(processes.running).toEqual(before);
  expect((await status(workspace)).phone).toEqual([mobile]);

  setSystemTime();
  portChecks.mockReset();
  processes.occupied.delete(3100);
  processes.running.delete(previous);
  expect(await restart(provider, { workspace, services: ['web-api'] })).toEqual({
    services: initial.services.filter(({ service }) => service === 'web-api'),
  });
  expect(await status(workspace)).toEqual({
    running: true,
    services: initial.services,
    phone: [mobile],
  });
});

it('waits for a killed service to release its port before relaunching on it', async () => {
  workspace = root;

  const initial = await startApi(workspace);

  processes.occupied.add(3100);
  portChecks.mockClear();
  portChecks.mockImplementation(() => processes.occupied.delete(3100));
  launches.mockClear();
  expect(await restart(provider, { workspace })).toEqual(initial);
  expect(portChecks).toHaveBeenCalledTimes(2);
  expect(launches).toHaveBeenCalledTimes(1);
  expect(await status(workspace)).toEqual({ running: true, services: initial.services });
});

it('reports the restart failure when releasing its own lease also fails', async () => {
  workspace = root;

  await startApi(workspace);

  const reservationPath = join(root, 'config/visor/managed-ports.json');

  processes.occupied.add(3100);
  portChecks.mockImplementation(() => {
    const { reservations } = JSON.parse(readFileSync(reservationPath, 'utf8'));

    // Another live workspace claims the port, so the cleanup lease update throws too.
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
    setSystemTime(new Date(Date.now() + 3_000));
  });

  await expect(restart(provider, { workspace })).rejects.toThrow(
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
      await start(provider, {
        workspace,
        services: ['web-api', 'store-api'],
        portRange: { min: 3100, max: 3199 },
      });
      await phone(provider, { workspace, service: 'web-client' });
      processes.running.clear();

      const port = retained === 'service' ? 3101 : 3102;

      const acquired = await start(provider, {
        workspace: other,
        services: ['web-api'],
        portRange: { min: port, max: port },
      });

      const reservationPath = join(root, 'config/visor/managed-ports.json');
      const reservations = await readFile(reservationPath, 'utf8');
      const state = await readFile(join(workspace, '.git/managed.json'), 'utf8');
      const owner = processOnPort(port);

      expect(acquired.services[0]?.port).toBe(port);
      expect(JSON.parse(reservations).reservations).toEqual([
        expect.objectContaining({ workspace: other, ports: [port] }),
      ]);
      launches.mockClear();
      await expect(restart(provider, { workspace, services: ['web-api'] })).rejects.toThrow(
        'reserved by another workspace',
      );
      expect(process.kill).not.toHaveBeenCalled();
      expect(launches).not.toHaveBeenCalled();
      expect(processes.running).toEqual(new Set([owner]));
      expect(await readFile(reservationPath, 'utf8')).toBe(reservations);
      expect(await readFile(join(workspace, '.git/managed.json'), 'utf8')).toBe(state);
      expect(await status(other)).toEqual({ running: true, services: acquired.services });
    } finally {
      await stop(other);
    }
  },
);

it('records replacement lease owners before readiness while retaining the temporary CLI owner', async () => {
  workspace = root;

  const initial = await start(provider, {
    workspace,
    services: ['web-api', 'store-api'],
    portRange: { min: 3100, max: 3199 },
  });

  const mobile = await phone(provider, { workspace, service: 'web-client' });
  const phonePid = processOnPort(mobile.port);
  const previous = initial.services.map(({ port }) => processOnPort(port));
  const reservationPath = join(root, 'config/visor/managed-ports.json');
  const duringReadiness: unknown[] = [];

  connections.mockClear();
  connections.mockImplementation(() => {
    duringReadiness.push(JSON.parse(readFileSync(reservationPath, 'utf8')));
  });
  expect(await restart(provider, { workspace })).toEqual(initial);
  expect(connections.mock.calls).toEqual([[3100], [3101]]);

  const replacements = initial.services.map(({ port }) => processOnPort(port));

  const owners = [...replacements, phonePid].map((pid) => ({
    pid,
    started: 'fixture-started',
  }));

  expect(replacements).not.toEqual(previous);
  expect(duringReadiness).toHaveLength(2);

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

  const initial = await start(provider, {
    workspace,
    services: ['web-api', 'store-api'],
    portRange: { min: 3100, max: 3199 },
  });

  const mobile = await phone(provider, { workspace, service: 'web-client' });
  const unselected = processOnPort(3101);
  const phonePid = processOnPort(mobile.port);

  processes.fail = true;
  await expect(restart(provider, { workspace, services: ['web-api'] })).rejects.toThrow();
  expect(processes.running).toEqual(new Set([unselected, phonePid]));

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
  expect((await status(workspace)).phone).toEqual([mobile]);

  processes.fail = false;
  launches.mockClear();
  expect(await restart(provider, { workspace, services: ['web-api'] })).toEqual({
    services: initial.services.filter(({ service }) => service === 'web-api'),
  });
  expect(launches).toHaveBeenCalledTimes(1);
  expect(processes.running.has(unselected)).toBe(true);
  expect(processes.running.has(phonePid)).toBe(true);
  expect(await status(workspace)).toEqual({
    running: true,
    services: initial.services,
    phone: [mobile],
  });
});

it('reconciles missing proxy routes when a selected service restarts', async () => {
  workspace = root;

  const run = mock<ContainerRun>(async () => ({ stdout: 'running', exitCode: 0 }));

  const initial = await start(
    provider,
    {
      workspace,
      services: ['web-api', 'store-api'],
      host: 'restart-fixture',
      portRange: { min: 3100, max: 3199 },
    },
    run,
  );

  const unselected = processOnPort(3101);
  const files = await readdir(proxyDirectory());
  const routePath = join(proxyDirectory(), files[0] ?? '');
  const routes = await readFile(routePath, 'utf8');

  traefik.unrouted = 100;
  run.mockClear();
  waits.instant = true;

  try {
    await expect(restart(provider, { workspace, services: ['web-api'] }, run)).rejects.toThrow(
      "The proxy isn't serving",
    );
  } finally {
    waits.instant = false;
  }

  expect(run).toHaveBeenCalledWith('docker', ['restart', 'visor-managed-proxy']);
  expect(processes.running.has(unselected)).toBe(true);
  expect(await readFile(routePath, 'utf8')).toBe(routes);
  expect(await status(workspace)).toEqual({ running: true, services: initial.services });

  traefik.unrouted = 0;
  run.mockClear();
  expect(await restart(provider, { workspace, services: ['web-api'] }, run)).toEqual({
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
        command: index === 0 ? 'managed-fixture' : join(root, 'missing-executable'),
        args: [],
      })),
  };

  await expect(start(failing, { workspace, services: ['web-api', 'store-api'] })).rejects.toThrow(
    'store-api did not start.',
  );
  expect(launches).toHaveBeenCalledTimes(1);
  expect(processes.running.size).toBe(0);
  expect(await status(workspace)).toEqual({ running: false, services: [] });
  expect(await readdir(join(workspace, '.git'))).not.toContain('managed.json');
  expect(
    JSON.parse(await readFile(join(root, 'config/visor/managed-ports.json'), 'utf8')).reservations,
  ).toEqual([]);
});

it('starts detached phone servers idempotently without changing the managed services', async () => {
  workspace = root;

  const api = await startApi(workspace);
  const before = launches.mock.calls.length;
  const input = { workspace, service: 'web-client' };
  const [first, second] = await Promise.all([phone(provider, input), phone(provider, input)]);

  expect(first).toEqual(second);
  expect(first).toMatchObject({
    service: 'web-client',
    port: 3101,
    urls: ['http://10.0.1.2:3101', 'http://10.0.0.2:3101'],
  });
  expect(launches.mock.calls).toHaveLength(before + 1);
  expect(launches.mock.calls.at(-1)?.[2]).toMatchObject({
    detached: true,
    cwd: workspace,
    env: { PORT: '3101', PHONE_PORT: '3101' },
  });
  expect(JSON.parse(launches.mock.calls.at(-1)?.[1][0] ?? '')).toEqual(api.services);
  expect(await status(workspace)).toEqual({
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

    const [first, second] = await Promise.all([
      phone(provider, { workspace, service: 'web-client' }),
      phone(provider, { workspace: other, service: 'web-client' }),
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
    await stop(other);
  }
});

it('requires each live API and rejects unsupported services without starting anything', async () => {
  workspace = root;
  await expect(phone(provider, { workspace, service: 'web-client' })).rejects.toThrow(
    'Start web-api first.',
  );
  await startApi(workspace);
  await expect(phone(provider, { workspace, service: 'store-client' })).rejects.toThrow(
    'Start store-api first.',
  );
  await expect(phone(provider, { workspace, service: 'web-api' })).rejects.toThrow(
    'does not support',
  );
  processes.running.clear();
  await expect(phone(provider, { workspace, service: 'web-client' })).rejects.toThrow(
    'Start web-api first.',
  );
});

it.each(['stop', 'remove'] as const)(
  '%s stops phone process groups and releases all reservations',
  async (command) => {
    workspace = root;
    await startApi(workspace);
    await phone(provider, { workspace, service: 'web-client' });

    const result = await runManagedCommand(provider, command, { workspace });

    expect(result).toEqual(command === 'stop' ? { stopped: 2 } : { removed: true });
    expect(processes.running.size).toBe(0);
    expect(await status(workspace)).toEqual({ running: false, services: [] });
    expect(
      JSON.parse(await readFile(join(root, 'config/visor/managed-ports.json'), 'utf8'))
        .reservations,
    ).toEqual([]);
  },
);

it('omits dead phone servers and restarts them without stopping the APIs', async () => {
  workspace = root;

  const api = await startApi(workspace);

  await phone(provider, { workspace, service: 'web-client' });

  const state = JSON.parse(await readFile(join(workspace, '.git/managed.json'), 'utf8'));

  processes.running.delete(state.phone[0].pid);
  expect(await status(workspace)).toEqual({ running: true, services: api.services });
  expect(await phone(provider, { workspace, service: 'web-client' })).toMatchObject({
    port: 3101,
  });
});

it('cleans up failed phone launches without stopping APIs or losing their reservation', async () => {
  workspace = root;

  const api = await startApi(workspace);

  processes.fail = true;
  await expect(phone(provider, { workspace, service: 'web-client' })).rejects.toThrow(
    'exited before it was ready',
  );
  expect(await status(workspace)).toEqual({ running: true, services: api.services });

  const reservations = JSON.parse(
    await readFile(join(root, 'config/visor/managed-ports.json'), 'utf8'),
  );

  expect(reservations.reservations[0].ports).toEqual([3100]);
});

it('runs a foreground phone until Ctrl-C, releasing only its port and process', async () => {
  workspace = root;

  const api = await startApi(workspace);
  const listeners = process.listeners('SIGINT');
  const running = foregroundPhone(provider, { workspace, service: 'web-client' });

  await eventually(async () => (await status(workspace)).phone?.length, {
    message: 'Timed out waiting for the phone to show in the status.',
  });

  expect((await status(workspace)).phone).toHaveLength(1);

  // The state is visible before readiness releases the startup lock.
  await eventually(
    async () => !(await readdir(join(workspace, '.git'))).includes('managed.json.lock'),
    { message: 'Timed out waiting for readiness to release the startup lock.' },
  );

  expect(launches.mock.calls.at(-1)?.[2].stdio).toBe('inherit');
  process.listeners('SIGINT').find((listener) => !listeners.includes(listener))!('SIGINT');
  expect(await running).toBe(0);
  expect(await status(workspace)).toEqual({ running: true, services: api.services });
});

it.each(['stop', 'remove'] as const)(
  '%s leaves a group alone once its recorded leader has exited, since its ID may be reused',
  async (command) => {
    workspace = root;
    await startApi(workspace);
    await phone(provider, { workspace, service: 'web-client' });

    const supervisors = [...processes.running];

    const others = supervisors.map((supervisor) => {
      const other = processes.next++;

      processes.running.add(other);
      processes.groups.set(other, supervisor);
      processes.running.delete(supervisor);

      return other;
    });

    const kill = spyOn(process, 'kill');

    try {
      await runManagedCommand(provider, command, { workspace });
      expect(await status(workspace)).toEqual({ running: false, services: [] });

      for (const supervisor of supervisors) {
        expect(kill).not.toHaveBeenCalledWith(-supervisor, 'SIGTERM');
        expect(kill).not.toHaveBeenCalledWith(-supervisor, 'SIGKILL');
      }

      for (const other of others) expect(processes.running.has(other)).toBe(true);
    } finally {
      for (const other of others) processes.running.delete(other);
    }
  },
);

it('waits for owned children after their service supervisor exits', async () => {
  workspace = root;
  await start(provider, {
    workspace,
    services: ['web-api'],
    portRange: { min: 3100, max: 3199 },
  });

  const supervisor = processOnPort(3100);
  const child = processes.next++;

  const signalled = Promise.withResolvers<void>();

  processes.running.add(child);
  processes.groups.set(child, supervisor);
  spyOn(process, 'kill').mockImplementation((pid) => {
    processes.running.delete(-pid);
    signalled.resolve();

    return true;
  });

  const stopping = stop(workspace);

  await signalled.promise;
  expect(processes.running.has(supervisor)).toBe(false);
  expect(processes.running.has(child)).toBe(true);
  expect(
    JSON.parse(await readFile(join(workspace, '.git', 'managed.json'), 'utf8')).services,
  ).toHaveLength(1);
  processes.running.delete(child);
  await stopping;
  await expect(readFile(join(workspace, '.git', 'managed.json'), 'utf8')).rejects.toThrow();
});
