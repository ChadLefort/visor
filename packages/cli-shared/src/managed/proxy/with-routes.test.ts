import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { execa } from 'execa';

import { PortInUseError } from '../containers/run';
import type { ContainerRun } from '../containers/run';
import { saveRouting } from './proxy';
import { fakeTraefik, routeDirectory } from './traefik.fixture';
import { withRoutes } from './with-routes';

const originalEnv = { ...process.env };

const provider = { hosts: { domain: 'shop', services: { 'web-api': 'api', 'web-client': 'app' } } };

let root: string;

const runningProxy = () =>
  mock<ContainerRun>(async (_command, args) => ({
    stdout: args[0] === 'ps' ? 'running' : args[1] === 'ls' ? 'visor-managed-proxy' : '',
    exitCode: 0,
  }));

const routeFileOf = async () => {
  const key = JSON.parse(await readFile(join(root, '.git', 'managed-routing.json'), 'utf8')) as {
    key: string;
  };

  return join(routeDirectory(), `${key.key}.yaml`);
};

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

const serve = <T>(run: ContainerRun, action: Parameters<typeof withRoutes<T>>[1]) =>
  withRoutes(
    {
      workspace: root,
      provider,
      ports: { 'web-api': 8080, 'web-client': 3000 },
      run,
      probe: fakeTraefik().probe,
    },
    action,
  );

it('serves nothing in a workspace without saved routing, and never asks Docker', async () => {
  const run = runningProxy();

  expect(await serve(run, async (routes) => routes)).toEqual({ state: 'unrouted' });
  await saveRouting(root, undefined, '/sources/shop');
  expect(await serve(run, async (routes) => routes)).toEqual({ state: 'unrouted' });
  expect(run).not.toHaveBeenCalled();
});

it('serves the saved names on the given ports while the action runs, then removes the file it added', async () => {
  await saveRouting(root, 'proj-7');

  const path = await routeFileOf();

  const during = await serve(runningProxy(), async (routes) => ({
    routes,
    file: await contents(path),
  }));

  expect(during.routes).toEqual({
    state: 'served',
    endpoints: [
      { service: 'web-api', port: 8080, origin: 'http://proj-7.api.shop.localhost' },
      { service: 'web-client', port: 3000, origin: 'http://proj-7.app.shop.localhost' },
    ],
  });
  expect(during.file).toContain('proj-7.app.shop.localhost');
  expect(during.file).toContain('http://host.docker.internal:3000');
  expect(await contents(path)).toBeUndefined();
});

it('puts back the routes the workspace had, even when the action fails or is interrupted', async () => {
  await saveRouting(root, 'proj-7');

  const path = await routeFileOf();

  await mkdir(routeDirectory(), { recursive: true });
  await writeFile(path, '{"before":true}');

  const listening = process.listenerCount('SIGINT');

  await expect(
    serve(runningProxy(), async () => {
      // oxlint-disable-next-line visor/comments -- a terminal sends Ctrl-C to the whole foreground process group
      // The terminal's Ctrl-C reaches this process too, which has to outlive it to put the routes back.
      expect(process.listenerCount('SIGINT')).toBe(listening + 1);
      throw new Error('dev server crashed');
    }),
  ).rejects.toThrow('dev server crashed');
  expect(await contents(path)).toBe('{"before":true}');
  expect(process.listenerCount('SIGINT')).toBe(listening);
});

it('leaves routes another start wrote during the run', async () => {
  await saveRouting(root, 'proj-7');

  const path = await routeFileOf();

  await serve(runningProxy(), async () => {
    await writeFile(path, '{"managed":true}');
  });

  expect(await contents(path)).toBe('{"managed":true}');
});

it("leaves a dev container's names to it", async () => {
  await saveRouting(root, 'proj-7');
  await writeFile(join(root, '.git', 'managed-container.json'), '{}');

  const run = runningProxy();

  expect(await serve(run, async (routes) => routes)).toEqual({ state: 'managed' });
  expect(run).not.toHaveBeenCalled();
});

it('still runs the action when the proxy cannot start, and says why', async () => {
  await saveRouting(root, 'proj-7');

  const run = mock<ContainerRun>(async (_command, args) => {
    if (args[0] === 'start') throw new PortInUseError();

    return { stdout: '', exitCode: 0 };
  });

  const routes = await serve(run, async (lent) => lent);

  expect(routes).toEqual({
    state: 'failed',
    error: expect.stringContaining('Port 80 is already in use'),
  });
  expect(await contents(await routeFileOf())).toBeUndefined();
});
