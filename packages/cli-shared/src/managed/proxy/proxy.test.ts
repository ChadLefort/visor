import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { execa } from 'execa';

import { ContainerFailure, PortInUseError } from '../containers/run';
import type { ContainerRun } from '../containers/run';
import { ManagedError } from '../provider';
import {
  awaitRoutes as waitForDesiredRoutes,
  ensureProxy,
  joinProxy,
  leaveProxy,
  proxyStatus,
  readRouting,
  removeRoutes,
  routeCompose,
  saveRouting,
  serviceOrigin,
  stopProxy,
  validateHost,
  writeRoutes,
} from './proxy';
import { fakeTraefik, routeDirectory, withoutComments } from './traefik.fixture';

const originalEnv = { ...process.env };

let traefik = fakeTraefik();

const awaitRoutes = async (
  endpoints: { service: string; port: number; origin: string }[],
  run: ContainerRun,
) =>
  waitForDesiredRoutes(
    await writeRoutes(
      { key: 'fixture', host: 'fixture', repo: 'fixture', workspace: root },
      endpoints,
    ),
    run,
    traefik.probe,
  );

const bookshop = {
  hosts: {
    domain: 'example',
    services: {
      'web-client': 'app',
      'store-client': 'store',
      'admin-client': 'admin',
      'web-api': 'api',
      'store-api': 'store-api',
    },
  },
};

let root: string;

beforeEach(async () => {
  traefik = fakeTraefik();
  root = await mkdtemp(join(tmpdir(), 'managed-proxy-'));
  process.env['XDG_CONFIG_HOME'] = root;
  await execa('git', ['init', '-b', 'main', root]);
});

afterEach(async () => {
  restoreEnv(originalEnv);
  await rm(root, { recursive: true, force: true });
});

it('validates the exact host label before saving and preserves the first value', async () => {
  for (const value of ['', 'PROJ-1', '-proj', 'proj-', 'a.b', 'a_b', 'a'.repeat(64), null, 5]) {
    expect(() => validateHost(value)).toThrow(ManagedError);
  }

  for (const value of [undefined, 'a', '1', 'a'.repeat(63), 'proj-5011']) {
    expect(() => validateHost(value)).not.toThrow();
  }

  await saveRouting(root, undefined, '/sources/My_Repo!');
  expect(await readRouting(root)).toBeUndefined();

  const routing = await saveRouting(root, 'proj-5011');

  expect(routing).toMatchObject({ host: 'proj-5011', repo: 'my-repo' });
  expect(await saveRouting(root)).toEqual(routing);
  await expect(saveRouting(root, 'proj-5012')).rejects.toThrow('already uses host');
  expect(serviceOrigin({}, routing, 'web', 49_000)).toBe('http://proj-5011.web.my-repo.localhost');
  expect(serviceOrigin({}, undefined, 'web', 49_000)).toBe('http://127.0.0.1:49000');
});

it('creates one shared proxy when two worktrees race, resumes it and never stops it', async () => {
  let network = false;
  let state = '';

  const run = mock<ContainerRun>(async (_command, args) => {
    let stdout = '';

    if (args[0] === 'network' && args[1] === 'ls') stdout = network ? 'visor-managed-proxy' : '';

    if (args[0] === 'network' && args[1] === 'create') network = true;

    if (args[0] === 'ps') stdout = state;

    if (args[0] === 'create') state = 'created';

    if (args[0] === 'start') state = 'running';

    return { stdout, exitCode: 0 };
  });

  await Promise.all([ensureProxy(run), ensureProxy(run)]);
  expect(run.mock.calls.filter(([, args]) => args[0] === 'create')).toHaveLength(1);

  const create = run.mock.calls.find(([, args]) => args[0] === 'create')?.[1] ?? [];

  expect(create).toEqual(
    expect.arrayContaining([
      'traefik:v3.7.15',
      '127.0.0.1:80:80',
      'unless-stopped',
      '/var/run/docker.sock:/var/run/docker.sock:ro',
      '--providers.docker.exposedbydefault=false',
      '--providers.file.watch=true',
      `${routeDirectory()}:/etc/traefik/dynamic:ro`,
    ]),
  );
  expect(create.join(' ')).not.toContain('--providers.docker.network');
  expect(create).toContain('--api.dashboard=true');

  expect(run).toHaveBeenCalledWith('docker', ['network', 'create', 'visor-managed-proxy']);
  expect(create.slice(0, 3)).toEqual(['create', '--name', 'visor-managed-proxy']);
  expect(create[create.indexOf('--network') + 1]).toBe('visor-managed-proxy');

  for (const label of [
    'com.docker.compose.project=visor',
    'com.docker.compose.service=managed-proxy',
    'traefik.enable=true',
    'traefik.http.routers.dashboard.rule=Host(`proxy.visor.localhost`)',
    'traefik.http.routers.dashboard.entrypoints=web',
    'traefik.http.routers.dashboard.service=api@internal',
  ]) {
    expect(create[create.indexOf(label) - 1]).toBe('--label');
  }

  expect(create.join(' ')).not.toMatch(/tls|api.insecure/);
  state = 'exited';
  await ensureProxy(run);
  expect(run.mock.calls.filter(([, args]) => args[0] === 'start')).toHaveLength(2);
  expect(run.mock.calls.some(([, args]) => args[0] === 'stop')).toBe(false);
});

it('stops only a running proxy and reports its state, dashboard and routed hosts', async () => {
  let state = '';

  const run = mock<ContainerRun>(async (_command, args) => {
    if (args[0] === 'stop') state = 'exited';

    return { stdout: args[0] === 'ps' ? state : '', exitCode: 0 };
  });

  expect(await proxyStatus(run)).toEqual({
    state: 'missing',
    dashboard: 'http://proxy.visor.localhost/dashboard/',
    hosts: [],
  });
  expect(await stopProxy(run)).toBe(false);

  const routing = await saveRouting(root, 'proj-5011');

  if (!routing) throw new Error('Missing routing');

  await writeRoutes(routing, [
    {
      service: 'web-api',
      port: 49_152,
      origin: serviceOrigin(bookshop, routing, 'web-api', 49_152),
    },
  ]);
  state = 'running';

  expect(await stopProxy(run)).toBe(true);
  expect(run).toHaveBeenCalledWith('docker', ['stop', 'visor-managed-proxy']);
  expect(await proxyStatus(run)).toMatchObject({
    state: 'exited',
    hosts: ['proj-5011.api.example.localhost'],
  });
});

it('publishes port 80 on every interface on Kiri, which cannot bind it to loopback alone', async () => {
  const run = mock<ContainerRun>(async (_command, args) => ({
    stdout: args[0] === 'info' ? 'Kiri\n' : '',
    exitCode: 0,
  }));

  await ensureProxy(run);

  const create = run.mock.calls.find(([, args]) => args[0] === 'create')?.[1] ?? [];

  expect(create[create.indexOf('--publish') + 1]).toBe('80:80');
});

it('explains port 80 collisions without leaking Docker output', async () => {
  const run = mock<ContainerRun>(async (_command, args) => {
    if (args[0] === 'start') {
      throw new PortInUseError();
    }

    return { stdout: '', exitCode: 0 };
  });

  await expect(ensureProxy(run)).rejects.toThrow(/Port 80.*Traefik.*lsof/);
});

it('writes complete per-worktree routes atomically and only removes its own file', async () => {
  const routing = await saveRouting(root, 'proj-5011');

  if (!routing) throw new Error('Missing routing');

  const other = { ...routing, key: 'other' };

  const endpoints = [
    {
      service: 'web-api',
      port: 49_152,
      origin: serviceOrigin(bookshop, routing, 'web-api', 49_152),
    },
  ];

  await writeRoutes(routing, endpoints);
  await writeRoutes(other, endpoints, 'owned-container', 8080);

  const path = join(routeDirectory(), `${routing.key}.yaml`);
  const text = await readFile(path, 'utf8');
  const route = JSON.parse(withoutComments(text));

  expect(text.split('\n')[0]).toBe(`# worktree ${root}`);

  expect(Object.values(route.http.routers)).toEqual([
    {
      rule: 'Host(`proj-5011.api.example.localhost`)',
      entryPoints: ['web'],
      service: `${routing.key}-web-api`,
    },
  ]);
  expect(JSON.stringify(route)).toContain('http://host.docker.internal:49152');
  expect(await readdir(routeDirectory())).toEqual(
    expect.arrayContaining([`${routing.key}.yaml`, 'other.yaml']),
  );
  expect((await readdir(routeDirectory())).some((name) => name.endsWith('.tmp'))).toBe(false);
  await removeRoutes(root);
  expect(await readdir(routeDirectory())).toEqual(['other.yaml']);
  expect(await readFile(join(routeDirectory(), 'other.yaml'), 'utf8')).toContain(
    'http://owned-container:8080',
  );
});

it('labels each generated service with its internal port and gives container callers proxy DNS', async () => {
  const routing = { host: 'proj-5011', repo: 'ignored', key: 'one', workspace: root };
  const compose = { services: { workspace: {} } };

  const ports = {
    'web-client': 3000,
    'store-client': 3001,
    'admin-client': 3002,
    'web-api': 8080,
    'store-api': 8081,
  };

  const routed = routeCompose(compose, bookshop, routing, ports);
  const text = JSON.stringify(routed);

  for (const name of ['app', 'store', 'admin', 'api', 'store-api']) {
    expect(text).toContain(`proj-5011.${name}.example.localhost`);
    expect(text).toContain(`proj-5011.${name}.example.localhost:127.0.0.1`);
  }

  expect(text).not.toContain('managed-proxy');
  expect(JSON.parse(text).services.workspace).toMatchObject({
    labels: { 'traefik.http.services.one-web-api.loadbalancer.server.port': '8080' },
  });
});

it('restarts the proxy when its watcher misses new routes, and fails if they still are not served', async () => {
  const run = mock<ContainerRun>(async () => ({ stdout: '', exitCode: 0 }));
  const endpoints = [{ service: 'web', port: 3001, origin: 'http://proj-1.web.site.localhost' }];

  traefik.unrouted = 25;

  await awaitRoutes(endpoints, run);
  expect(run).toHaveBeenCalledWith('docker', ['restart', 'visor-managed-proxy']);

  traefik.unrouted = 1000;

  const failure = await awaitRoutes(endpoints, run).catch((error: unknown) => error);

  expect(failure).toBeInstanceOf(ManagedError);
  expect((failure as Error).message).toContain("isn't serving proj-1.web.site.localhost");
});

it('restarts the proxy when its status API is unavailable', async () => {
  traefik.status = 503;

  const run = mock<ContainerRun>(async () => ({ stdout: '', exitCode: 0 }));

  const failed = awaitRoutes(
    [{ service: 'web', port: 3000, origin: 'http://test.localhost' }],
    run,
  ).catch((error: unknown) => error);

  expect(await failed).toBeInstanceOf(ManagedError);
  expect(run).toHaveBeenCalledWith('docker', ['restart', 'visor-managed-proxy']);
});

it('serializes shared recovery and rechecks the routes before restarting', async () => {
  traefik.unrouted = 1000;

  const run = mock<ContainerRun>(async () => {
    traefik.unrouted = 0;

    return { stdout: '', exitCode: 0 };
  });

  const endpoints = [{ service: 'web', port: 3000, origin: 'http://test.localhost' }];

  await Promise.all([awaitRoutes(endpoints, run), awaitRoutes(endpoints, run)]);
  expect(run).toHaveBeenCalledTimes(1);
});

it('does not accept a disabled route as ready', async () => {
  traefik.body = JSON.stringify({
    routers: {
      'fixture-web@file': {
        rule: 'Host(`test.localhost`)',
        status: 'disabled',
        service: 'fixture-web',
      },
    },
    services: {},
  });

  const run = mock<ContainerRun>(async () => ({ stdout: '', exitCode: 0 }));

  const failed = awaitRoutes(
    [{ service: 'web', port: 3000, origin: 'http://test.localhost' }],
    run,
  ).catch((error: unknown) => error);

  expect(await failed).toBeInstanceOf(ManagedError);
  expect(run).toHaveBeenCalledTimes(1);
});

it('joins only when needed and propagates network connection failures', async () => {
  const run = mock<ContainerRun>(async (_command, args) => ({
    stdout: args[0] === 'ps' ? 'proxy' : '{}',
    exitCode: 0,
  }));

  await joinProxy('pi-test', run);
  expect(run).toHaveBeenLastCalledWith('docker', [
    'network',
    'connect',
    '--alias',
    'managed-proxy',
    'pi-test_default',
    'visor-managed-proxy',
  ]);
  run.mockClear();
  run
    .mockResolvedValueOnce({ stdout: 'proxy', exitCode: 0 })
    .mockResolvedValueOnce({ stdout: '{"pi-test_default":{}}', exitCode: 0 });
  await joinProxy('pi-test', run);
  expect(run).toHaveBeenCalledTimes(2);
  run
    .mockResolvedValueOnce({ stdout: 'proxy', exitCode: 0 })
    .mockResolvedValueOnce({ stdout: '{}', exitCode: 0 })
    .mockRejectedValueOnce(new ManagedError('connect failed'));
  await expect(joinProxy('pi-test', run)).rejects.toThrow('connect failed');
  run.mockClear();
  run.mockResolvedValueOnce({ stdout: '', exitCode: 0 });
  await joinProxy('pi-test', run, true);
  expect(run).toHaveBeenCalledTimes(1);
  run
    .mockResolvedValueOnce({ stdout: '', exitCode: 0 })
    .mockRejectedValueOnce(new ManagedError('missing proxy'));
  await expect(joinProxy('pi-test', run)).rejects.toThrow('missing proxy');
});

it.each([502, 504])('does not accept a proxy gateway error %s as ready', async (status) => {
  traefik.status = status;
  traefik.unrouted = 1000;

  const run = mock<ContainerRun>(async () => ({ stdout: '', exitCode: 0 }));

  const failure = await awaitRoutes(
    [{ service: 'web', port: 3000, origin: 'http://test.localhost' }],
    run,
  ).catch((error: unknown) => error);

  expect(failure).toBeInstanceOf(ManagedError);
  expect((failure as Error).message).toContain("isn't serving");
});

it('leaves the proxy with one disconnect, taking not connected as already left', async () => {
  const run = mock<ContainerRun>(async () => ({ stdout: '', exitCode: 0 }));
  const failed = (output: string) => new ContainerFailure('Container command failed.', output);

  run.mockRejectedValueOnce(
    failed(
      'Error response from daemon: container 1a2b is not connected to network pi-test_default',
    ),
  );
  await expect(leaveProxy('pi-test', run)).resolves.toBeUndefined();
  expect(run.mock.calls).toEqual([
    ['docker', ['network', 'disconnect', 'pi-test_default', 'visor-managed-proxy']],
  ]);

  run.mockRejectedValueOnce(failed('Error response from daemon: permission denied'));
  await expect(leaveProxy('pi-test', run)).rejects.toThrow('Container command failed.');
});

it('reconciles an enabled route still pointing at a previous backend', async () => {
  traefik.stale = true;

  const run = mock<ContainerRun>(async () => {
    traefik.stale = false;

    return { stdout: '', exitCode: 0 };
  });

  await awaitRoutes([{ service: 'web', port: 3000, origin: 'http://test.localhost' }], run);
  expect(run).toHaveBeenCalledWith('docker', ['restart', 'visor-managed-proxy']);
});
