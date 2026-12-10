import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { readProcessOwner } from '@visor/cli-shared/process/process-owner';
import { execa } from 'execa';

import { PortInUseError } from '../containers/run';
import type { ContainerRun } from '../containers/run';
import { readRouting, routeFile } from './proxy';
import { fakeTraefik, routeDirectory } from './traefik.fixture';
import { withRoutes } from './with-routes';

const originalEnv = { ...process.env };

const provider = { hosts: { domain: 'shop', services: { 'web-api': 'api', 'web-client': 'app' } } };

const self = { pid: 4242, started: 'fixture-started' };

let root: string;

const runningProxy = () =>
  mock<ContainerRun>(async (_command, args) => ({
    stdout: args[0] === 'ps' ? 'running' : args[1] === 'ls' ? 'visor-managed-proxy' : '',
    exitCode: 0,
  }));

const routes = () => readdir(routeDirectory()).catch(() => []);

const contents = (path: string) => readFile(path, 'utf8').catch(() => undefined);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'with-routes-'));
  process.env['XDG_CONFIG_HOME'] = join(root, 'config');
  await execa('git', ['init', '-b', 'main', root]);
});

afterEach(async () => {
  restoreEnv(originalEnv);
  await rm(root, { recursive: true, force: true });
});

const serve = <T>(
  run: ContainerRun,
  action: Parameters<typeof withRoutes<T>>[1],
  {
    workspace = root,
    ports = { 'web-api': 8080, 'web-client': 3000 },
  }: { workspace?: string; ports?: Record<string, number> } = {},
) =>
  withRoutes(
    { workspace, provider, ports, run, probe: fakeTraefik().probe, owner: async () => self },
    action,
  );

it('serves nothing outside a Git worktree, and never asks Docker', async () => {
  const run = runningProxy();

  expect(await serve(run, async (lent) => lent, { workspace: tmpdir() })).toEqual({
    state: 'unrouted',
  });
  expect(run).not.toHaveBeenCalled();
});

it('names the worktree from a subdirectory, serves it while the action runs, then removes its routes', async () => {
  const subdirectory = join(root, 'apps', 'web');

  await mkdir(subdirectory, { recursive: true });

  const during = await serve(runningProxy(), async (lent) => ({ lent, files: await routes() }), {
    workspace: subdirectory,
  });

  const routing = await readRouting(root);

  expect(routing).toMatchObject({ host: 'main', automatic: true });
  expect(during.lent).toEqual({
    state: 'served',
    endpoints: [
      { service: 'web-api', port: 8080, origin: 'http://main.api.shop.localhost' },
      { service: 'web-client', port: 3000, origin: 'http://main.app.shop.localhost' },
    ],
  });
  expect(during.files.toSorted((left, right) => left.localeCompare(right))).toEqual([
    `${routing?.key}.web-api.yaml`,
    `${routing?.key}.web-client.yaml`,
  ]);
  expect(await routes()).toEqual([]);
});

it('removes its routes when the action fails, and outlives Ctrl-C while it runs', async () => {
  const listening = process.listenerCount('SIGINT');

  await expect(
    serve(runningProxy(), async () => {
      // oxlint-disable-next-line visor/comments -- a terminal sends Ctrl-C to the whole foreground process group
      // The terminal's Ctrl-C reaches this process too, which has to outlive it to remove the routes.
      expect(process.listenerCount('SIGINT')).toBe(listening + 1);
      throw new Error('dev server crashed');
    }),
  ).rejects.toThrow('dev server crashed');
  expect(await routes()).toEqual([]);
  expect(process.listenerCount('SIGINT')).toBe(listening);
});

it('keeps routes for services other runs in the worktree serve', async () => {
  const live = await readProcessOwner(process.pid);

  await withRoutes(
    {
      workspace: root,
      provider,
      ports: { 'web-api': 8080 },
      run: runningProxy(),
      probe: fakeTraefik().probe,
      owner: async () => live,
    },
    async () => {
      const second = await serve(runningProxy(), async (lent) => lent, {
        ports: { 'web-api': 9090, 'web-client': 3000 },
      });

      const key = (await readRouting(root))?.key;

      expect(second).toEqual({
        state: 'served',
        endpoints: [
          { service: 'web-client', port: 3000, origin: 'http://main.app.shop.localhost' },
        ],
      });
      expect(await contents(routeFile(key ?? '', 'web-api'))).toContain(':8080');
    },
  );

  expect(await routes()).toEqual([]);
});

it("serves only the services the worktree's managed stack does not", async () => {
  const server = Bun.serve({ port: 0, fetch: () => new Response('managed') });
  const owner = await readProcessOwner(process.pid);

  await writeFile(
    join(root, '.git', 'managed.json'),
    JSON.stringify({
      services: [
        {
          service: 'web-api',
          port: server.port,
          origin: 'http://main.api.shop.localhost',
          ...owner,
        },
      ],
    }),
  );

  try {
    expect(await serve(runningProxy(), async (lent) => lent)).toEqual({
      state: 'served',
      endpoints: [{ service: 'web-client', port: 3000, origin: 'http://main.app.shop.localhost' }],
    });
  } finally {
    await server.stop(true);
  }
});

it("leaves a dev container's names to it", async () => {
  await writeFile(join(root, '.git', 'managed-container.json'), '{}');

  const run = runningProxy();

  expect(await serve(run, async (lent) => lent)).toEqual({ state: 'elsewhere' });
  expect(run).not.toHaveBeenCalled();
});

it('still runs the action when the proxy cannot start, and says why', async () => {
  const run = mock<ContainerRun>(async (_command, args) => {
    if (args[0] === 'start') throw new PortInUseError();

    return { stdout: '', exitCode: 0 };
  });

  expect(await serve(run, async (lent) => lent)).toEqual({
    state: 'failed',
    error: expect.stringContaining('Port 80 is already in use'),
  });
  expect(await routes()).toEqual([]);
});
