import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { setImmediate } from 'node:timers';

import { restoreEnv } from '@visor/cli-shared/env.fixture';

import type { ContainerRun } from '../containers/run';

const originalEnv = { ...process.env };

// The proxy check asks Traefik over HTTP; tests answer for it without touching port 80.
const traefik = {
  unrouted: 0,
  status: 200,
  body: undefined as string | undefined,
  stale: false,
  // The dashboard address the running proxy answers at; any other gets Traefik's 404.
  dashboard: 'proxy.visor.localhost',
  asked: [] as string[],
};

let desiredProxyConfig: {
  routers: Record<string, object>;
  services: Record<string, { loadBalancer: { servers: { url: string }[] } }>;
} = { routers: {}, services: {} };
const actualHttp = { ...(await import('node:http')) };
const timerPromises = { ...(await import('node:timers/promises')) };

await mock.module('node:timers/promises', () => ({
  ...timerPromises,
  setTimeout: () => new Promise((resolve) => setImmediate(resolve)),
}));
await mock.module('node:http', async () => {
  const { EventEmitter: Emitter } = await import('node:events');

  return {
    ...actualHttp,
    get: (options: { headers: { Host: string } }, respond: (response: unknown) => void) => {
      const routed = traefik.unrouted <= 0;
      const known = options.headers.Host === traefik.dashboard;

      traefik.asked.push(options.headers.Host);

      const response = Object.assign(new Emitter(), {
        setEncoding: () => {},
        statusCode: known ? traefik.status : 404,
      });

      traefik.unrouted -= 1;
      queueMicrotask(() => {
        const configurations = [{ http: structuredClone(desiredProxyConfig) }];

        const routers = Object.fromEntries(
          configurations.flatMap((config) =>
            Object.entries(config.http.routers).map(([name, router]) => [
              `${name}@file`,
              { ...(router as object), status: 'enabled' },
            ]),
          ),
        );

        const services = Object.fromEntries(
          configurations.flatMap((config) =>
            Object.entries(config.http.services).map(([name, service]) => [
              `${name}@file`,
              {
                ...(service as { loadBalancer: { servers: { url: string }[] } }),
                status: 'enabled',
              },
            ]),
          ),
        );

        if (traefik.stale) {
          for (const service of Object.values(services))
            service.loadBalancer.servers = [{ url: 'http://old-target:9999' }];
        }

        respond(response);
        response.emit(
          'data',
          traefik.body ?? JSON.stringify({ routers: routed ? routers : {}, services }),
        );
        response.emit('end');
      });

      return new Emitter();
    },
  };
});

const { mkdtemp, readdir, readFile, rm } = await import('node:fs/promises');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { execa } = await import('execa');
const { ManagedError } = await import('../provider');
const { ContainerFailure } = await import('../containers/run');

const {
  awaitRoutes: waitForDesiredRoutes,
  ensureProxy,
  joinProxy,
  leaveProxy,
  proxyDirectory,
  readRouting,
  removeRoutes,
  routeCompose,
  saveRouting,
  serviceOrigin,
  validateHost,
  writeRoutes,
} = await import('./proxy');

const awaitRoutes = async (
  endpoints: { service: string; port: number; origin: string }[],
  run: ContainerRun,
) => {
  const desired = await writeRoutes(
    { key: 'fixture', host: 'fixture', repo: 'fixture' },
    endpoints,
  );

  desiredProxyConfig = desired;

  return waitForDesiredRoutes(desired, run);
};

// A provider's fixed names, as it declares them.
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
  root = await mkdtemp(join(tmpdir(), 'managed-proxy-'));
  process.env['XDG_CONFIG_HOME'] = root;
  await execa('git', ['init', '-b', 'main', root]);
});

afterEach(async () => {
  restoreEnv(originalEnv);
  await rm(root, { recursive: true, force: true });
});

it('validates the exact host label before saving and preserves the first value', async () => {
  for (const value of ['', 'PROJ-1', '-proj', 'proj-', 'a.b', 'a_b', 'a'.repeat(64), null, 5])
    expect(() => validateHost(value)).toThrow(ManagedError);

  for (const value of [undefined, 'a', '1', 'a'.repeat(63), 'proj-5011'])
    expect(() => validateHost(value)).not.toThrow();

  await saveRouting(root, undefined, '/sources/My_Repo!');
  expect(await readRouting(root)).toBeUndefined();

  const routing = await saveRouting(root, 'proj-5011');

  expect(routing).toMatchObject({ host: 'proj-5011', repo: 'my-repo' });
  expect(await saveRouting(root)).toEqual(routing);
  await expect(saveRouting(root, 'proj-5012')).rejects.toThrow('already uses host');
  expect(serviceOrigin({}, routing, 'web', 49000)).toBe('http://proj-5011.web.my-repo.localhost');
  expect(serviceOrigin({}, undefined, 'web', 49000)).toBe('http://127.0.0.1:49000');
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
      `${proxyDirectory()}:/etc/traefik/dynamic:ro`,
    ]),
  );
  // Stacks keep to their own networks, which the proxy joins; it names no shared one.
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

it('publishes port 80 on every interface on Kiri, which cannot bind it to loopback alone', async () => {
  const run = mock<ContainerRun>(async (_command, args) => ({
    stdout: args[0] === 'info' ? 'Kiri\n' : '',
    exitCode: 0,
  }));

  await ensureProxy(run);

  const create = run.mock.calls.find(([, args]) => args[0] === 'create')?.[1] ?? [];

  expect(create[create.indexOf('--publish') + 1]).toBe('80:80');
});

describe('the proxy from before the rename', () => {
  const legacy = (listing: string) => {
    const run = mock<ContainerRun>(async (_command, args) => {
      if (args[0] === 'ps' && args.includes('name=^/managed-proxy$'))
        return { stdout: listing, exitCode: 0 };

      if (args[0] === 'inspect')
        return { stdout: '{"managed-proxy":{},"pi-proj-1_default":{}}', exitCode: 0 };

      if (args[0] === 'network' && args[1] === 'rm')
        throw new ContainerFailure('Container command failed.', 'network has active endpoints');

      return { stdout: args[0] === 'ps' ? 'running' : '', exitCode: 0 };
    });

    return run;
  };

  const removed = (run: ReturnType<typeof legacy>) =>
    run.mock.calls.some(([, args]) => args[0] === 'rm' && args.includes('managed-proxy'));

  it('removes a Visor proxy and joins the running stacks it had joined', async () => {
    const run = legacy('traefik:v3.7.15\tHost(`traefik.localhost`)\tapi@internal\n');

    await ensureProxy(run);
    expect(run).toHaveBeenCalledWith('docker', ['rm', '--force', 'managed-proxy']);
    expect(run).toHaveBeenCalledWith('docker', ['network', 'rm', 'managed-proxy']);
    expect(run).toHaveBeenLastCalledWith('docker', [
      'network',
      'connect',
      '--alias',
      'managed-proxy',
      'pi-proj-1_default',
      'visor-managed-proxy',
    ]);
    expect(run.mock.calls.filter(([, args]) => args[1] === 'connect')).toHaveLength(1);
  });

  it.each([
    ['another image', 'nginx:1\tHost(`traefik.localhost`)\tapi@internal'],
    ['other labels', 'traefik:v3.7.15\tHost(`proxy.localhost`)\tapi@internal'],
    ['no labels', 'traefik:v3.7.15\t\t'],
    ['no container', ''],
  ])('leaves a managed-proxy with %s alone', async (_case, listing) => {
    const run = legacy(listing);

    await ensureProxy(run);
    expect(removed(run)).toBe(false);
    expect(run.mock.calls.some(([, args]) => args[0] === 'inspect')).toBe(false);
  });
});

it('explains port 80 collisions without leaking Docker output', async () => {
  const run = mock<ContainerRun>(async (_command, args) => {
    if (args[0] === 'start')
      throw new ManagedError('A fixed host port in this dev container config is already in use.');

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
      port: 49152,
      origin: serviceOrigin(bookshop, routing, 'web-api', 49152),
    },
  ];

  await writeRoutes(routing, endpoints);
  await writeRoutes(other, endpoints, 'owned-container', 8080);

  const path = join(proxyDirectory(), `${routing.key}.yaml`);
  const route = JSON.parse(await readFile(path, 'utf8'));

  expect(Object.values(route.http.routers)).toEqual([
    {
      rule: 'Host(`proj-5011.api.example.localhost`)',
      entryPoints: ['web'],
      service: `${routing.key}-web-api`,
    },
  ]);
  expect(JSON.stringify(route)).toContain('http://host.docker.internal:49152');
  expect(await readdir(proxyDirectory())).toEqual(
    expect.arrayContaining([`${routing.key}.yaml`, 'other.yaml']),
  );
  expect((await readdir(proxyDirectory())).some((name) => name.endsWith('.tmp'))).toBe(false);
  await removeRoutes(root);
  expect(await readdir(proxyDirectory())).toEqual(['other.yaml']);
  expect(await readFile(join(proxyDirectory(), 'other.yaml'), 'utf8')).toContain(
    'http://owned-container:8080',
  );
});

it('labels each generated service with its internal port and gives container callers proxy DNS', async () => {
  const routing = { host: 'proj-5011', repo: 'ignored', key: 'one' };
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
    // The workspace's own port 80 forwards to the proxy.
    expect(text).toContain(`proj-5011.${name}.example.localhost:127.0.0.1`);
  }

  // Each stack keeps to its own network, so `firebase` and friends only ever mean its own.
  expect(text).not.toContain('managed-proxy');
  expect(compose.services.workspace).toMatchObject({
    labels: { 'traefik.http.services.one-web-api.loadbalancer.server.port': '8080' },
  });
});

it('restarts the proxy when its watcher misses new routes, and fails if they still are not served', async () => {
  const run = mock<ContainerRun>(async () => ({ stdout: '', exitCode: 0 }));
  const endpoints = [{ service: 'web', port: 3001, origin: 'http://proj-1.web.site.localhost' }];

  traefik.unrouted = 25;

  const healed = awaitRoutes(endpoints, run);

  await healed;
  expect(run).toHaveBeenCalledWith('docker', ['restart', 'visor-managed-proxy']);

  traefik.unrouted = 1_000;

  const failed = awaitRoutes(endpoints, run).catch((error: unknown) => error);

  const failure = await failed;

  expect(failure).toBeInstanceOf(ManagedError);
  expect((failure as Error).message).toContain("isn't serving proj-1.web.site.localhost");
  traefik.unrouted = 0;
});

it('restarts the proxy when its status API is unavailable', async () => {
  traefik.status = 503;

  const run = mock<ContainerRun>(async () => ({ stdout: '', exitCode: 0 }));

  try {
    const failed = awaitRoutes(
      [{ service: 'web', port: 3000, origin: 'http://test.localhost' }],
      run,
    ).catch((error: unknown) => error);

    expect(await failed).toBeInstanceOf(ManagedError);
    expect(run).toHaveBeenCalledWith('docker', ['restart', 'visor-managed-proxy']);
  } finally {
    traefik.status = 200;
  }
});

it('checks routes at the new dashboard address, and at the old one on a proxy from before', async () => {
  const run = mock<ContainerRun>(async () => ({ stdout: '', exitCode: 0 }));
  const endpoints = [{ service: 'web', port: 3000, origin: 'http://test.localhost' }];

  traefik.asked = [];
  await awaitRoutes(endpoints, run);
  expect(traefik.asked).toEqual(['proxy.visor.localhost']);

  traefik.dashboard = 'traefik.localhost';
  traefik.asked = [];

  try {
    await awaitRoutes(endpoints, run);
    expect(traefik.asked).toEqual(['proxy.visor.localhost', 'traefik.localhost']);
    expect(run).not.toHaveBeenCalled();
  } finally {
    traefik.dashboard = 'proxy.visor.localhost';
  }
});

it('serializes shared recovery and rechecks the routes before restarting', async () => {
  traefik.unrouted = 1_000;

  const run = mock<ContainerRun>(async () => {
    traefik.unrouted = 0;

    return { stdout: '', exitCode: 0 };
  });

  try {
    const endpoints = [{ service: 'web', port: 3000, origin: 'http://test.localhost' }];
    const completed = Promise.all([awaitRoutes(endpoints, run), awaitRoutes(endpoints, run)]);

    await completed;
    expect(run).toHaveBeenCalledTimes(1);
  } finally {
    traefik.unrouted = 0;
  }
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

  try {
    const failed = awaitRoutes(
      [{ service: 'web', port: 3000, origin: 'http://test.localhost' }],
      run,
    ).catch((error: unknown) => error);

    expect(await failed).toBeInstanceOf(ManagedError);
    expect(run).toHaveBeenCalledTimes(1);
  } finally {
    traefik.body = undefined;
  }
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

  const failed = awaitRoutes(
    [{ service: 'web', port: 3000, origin: 'http://test.localhost' }],
    run,
  ).catch((error: unknown) => error);

  const failure = await failed;

  expect(failure).toBeInstanceOf(ManagedError);
  expect((failure as Error).message).toContain("isn't serving");
  traefik.status = 200;
  traefik.unrouted = 0;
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

  try {
    const ready = awaitRoutes(
      [{ service: 'web', port: 3000, origin: 'http://test.localhost' }],
      run,
    );

    await ready;
    expect(run).toHaveBeenCalledWith('docker', ['restart', 'visor-managed-proxy']);
  } finally {
    traefik.stale = false;
  }
});
