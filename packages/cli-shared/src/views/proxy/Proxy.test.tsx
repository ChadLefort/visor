import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { testRender } from '@opentui/react/test-utils';
import { AppShell } from '@visor/cli-shared/app/AppShell';
import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { sharedViews } from '@visor/cli-shared/app/views';
import { noChats } from '@visor/cli-shared/chat/backend/backend.fixture';
import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { AI_USAGE_DEFAULTS } from '@visor/cli-shared/features/ai-usage/config';
import { noGithub } from '@visor/cli-shared/features/github/client.fixture';
import { managedClient } from '@visor/cli-shared/managed/client';
import type { ManagedRunner } from '@visor/cli-shared/managed/client';
import { PortInUseError } from '@visor/cli-shared/managed/containers/run';
import type { ContainerRun } from '@visor/cli-shared/managed/containers/run';
import { saveRouting, writeRoutes } from '@visor/cli-shared/managed/proxy/proxy';
import { routeDirectory } from '@visor/cli-shared/managed/proxy/traefik.fixture';
import { readProcessOwner } from '@visor/cli-shared/process/process-owner';
import type { ManagedEndpoint } from '@visor/shared/cli/managed-services';
import { eventually } from '@visor/testing/eventually.fixture';
import { execa } from 'execa';
import { act } from 'react';
import { z } from 'zod';

const WAIT_MS = 10_000;
const MAX_FOCUS_MOVES = 40;

const originalEnv = { ...process.env };

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();

  restoreEnv(originalEnv);
});

const definition: AppDefinition = {
  sections: [],
  views: sharedViews,
  worktree: { label: 'Worktree' },
};

// oxlint-disable-next-line visor/comments -- the owner's git config can sign commits or run hooks
// The owner's hooks, signing and identity stay out of the throwaway repository.
const git = (cwd: string, ...args: string[]) =>
  execa(
    'git',
    [
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      ...args,
    ],
    { cwd },
  );

const gitDirOf = async (path: string) =>
  (await git(path, 'rev-parse', '--absolute-git-dir')).stdout.trim();

const endpoint = (host: string, service: string, port: number): ManagedEndpoint => ({
  service,
  port,
  origin: `http://${host}.${service}.shop.localhost`,
});

const buildRepository = async (directory: string, routed: boolean) => {
  const repo = join(directory, 'shop');
  const root = join(directory, 'shop.worktrees');

  await mkdir(repo);
  await git(repo, 'init', '--quiet', '--initial-branch=main');
  await writeFile(join(repo, 'README.md'), 'fixture\n');
  await git(repo, 'add', '.');
  await git(repo, 'commit', '--quiet', '-m', 'init');

  for (const name of ['hosted', 'box', 'plain', 'side']) {
    await git(repo, 'worktree', 'add', '--quiet', '-b', name, join(root, name));
  }

  await mkdir(join(root, 'hosted', 'node_modules'));
  await writeFile(join(await gitDirOf(join(root, 'box')), 'managed-container.json'), '{}');

  if (routed) {
    const hosted = await saveRouting(join(root, 'hosted'), 'ap-1');

    await saveRouting(join(root, 'box'), 'ap-2');

    await writeRoutes(hosted, [endpoint('ap-1', 'api', 3001)]);

    const side = await saveRouting(join(root, 'side'), 'ap-3');

    await writeRoutes(side, [endpoint('ap-3', 'app', 3300)], {
      owner: await readProcessOwner(process.pid),
    });
    await writeRoutes(hosted, [endpoint('ap-1', 'app', 3101)], {
      owner: { pid: 4_194_304, started: 'a run that ended' },
    });

    await writeFile(
      join(routeDirectory(), `${hosted.key}.yaml`),
      JSON.stringify({
        http: {
          routers: { [`${hosted.key}-api`]: { rule: 'Host(`ap-1.api.shop.localhost`)' } },
          services: {},
        },
      }),
    );

    const plain = await saveRouting(join(root, 'plain'), 'ap-4');

    await writeRoutes(plain, [endpoint('ap-4', 'api', 3400)]);

    await writeRoutes(
      { key: 'f'.repeat(20), host: 'gone', repo: 'shop', workspace: join(root, 'deleted') },
      [endpoint('gone', 'api', 3999)],
    );

    const other = join(directory, 'bookshop');

    await mkdir(other);
    await git(other, 'init', '--quiet', '--initial-branch=main');
    await writeRoutes({ key: 'e'.repeat(20), host: 'ap-9', repo: 'bookshop', workspace: other }, [
      endpoint('ap-9', 'api', 3900),
    ]);
  }

  return { repo, root };
};

type Fixture = { docker?: boolean; routed?: boolean; proxy?: string; portInUse?: boolean };

const WorkspaceSchema = z.object({ workspace: z.string() });

const openProxy = async ({
  docker = true,
  routed = true,
  proxy = 'running',
  portInUse = false,
}: Fixture = {}) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-proxy-view-')));

  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  process.env['XDG_CONFIG_HOME'] = join(directory, 'config');

  const { repo, root } = await buildRepository(directory, routed);
  const hosted = join(root, 'hosted');
  const running = new Map([[hosted, [endpoint('ap-1', 'api', 3001)]]]);
  const calls: [string, object][] = [];
  const dockerCalls: string[][] = [];
  let state = proxy;

  const run: ManagedRunner = async (command, input) => {
    calls.push([command, input]);

    const workspace = WorkspaceSchema.safeParse(input).data?.workspace ?? '';

    switch (command) {
      case 'services':
        return {
          ok: true,
          result: ['api', 'app'].map((id) => ({
            id,
            kind: 'api',
            dependencies: [],
            setupFiles: [],
          })),
        };
      case 'status': {
        if (workspace.endsWith('plain')) return { ok: false, error: 'status failed' };

        const services = running.get(workspace) ?? [];

        return { ok: true, result: { running: services.length > 0, services } };
      }
      case 'stop':
        running.delete(workspace);

        return { ok: true, result: { stopped: 1 } };
      case 'start':
        running.set(workspace, [
          endpoint(workspace.endsWith('box') ? 'ap-2' : 'ap-1', 'api', 3001),
        ]);

        return { ok: true, result: { services: running.get(workspace) } };
      default:
        return { ok: false, error: `The fixture has no ${command}.` };
    }
  };

  const containers: ContainerRun = async (_command, args) => {
    dockerCalls.push(args);

    if (args[0] === 'start' && portInUse) throw new PortInUseError();

    if (args[0] === 'start') state = 'running';

    if (args[0] === 'stop') state = 'exited';

    return {
      stdout: args[0] === 'ps' ? state : args[1] === 'ls' ? 'visor-managed-proxy' : '',
      exitCode: 0,
    };
  };

  let setup!: Awaited<ReturnType<typeof testRender>>;

  await act(async () => {
    setup = await testRender(
      <AppShell
        github={noGithub}
        definition={definition}
        chats={noChats}
        ring={() => {}}
        config={{
          environments: [],
          process_matchers: [],
          ai_usage: AI_USAGE_DEFAULTS,
          worktree: { repo, root },
        }}
        managed={managedClient({
          select: async () => ({ name: 'fixture', services: [], launches: () => [] }),
          run,
          docker: { ready: async () => docker, workspaces: async () => [], run: containers },
        })}
        appearance={{
          read: async () => undefined,
          choose: async () => {
            throw new Error('This test saves no theme.');
          },
        }}
        initialView={{ name: 'proxy' }}
        onExit={async () => {}}
      />,
      { width: 100, height: 40 },
    );
  });

  // oxlint-disable-next-line visor/comments -- testRender turns on React's act() checks until the renderer is destroyed
  // The view loads from Git, files and fixtures as it goes, so the test polls frames instead of wrapping each update.
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  cleanups.push(async () => setup.renderer.destroy());

  const frame = async () => {
    await setup.renderOnce();

    return setup.captureCharFrame();
  };

  const waitFor = (text: string) =>
    eventually(
      async () => {
        const current = await frame();

        return current.includes(text) ? current : undefined;
      },
      { timeout: WAIT_MS, message: `Timed out waiting for "${text}"` },
    );

  const press = (key: string) => setup.mockInput.pressKey(key);

  const focusedLine = (current: string) =>
    current.split('\n').find((line) => /^\s*→/.test(line)) ?? '';

  const choose = async (text: string) => {
    for (let moves = 0; moves < MAX_FOCUS_MOVES; moves += 1) {
      const current = await waitFor(text);

      if (focusedLine(current).includes(text)) return press('RETURN');

      const lines = current.split('\n');
      const target = lines.findIndex((line) => line.includes(text));
      const focused = lines.findIndex((line) => /^\s*→/.test(line));

      press(target > focused ? 'j' : 'k');
    }

    throw new Error(`Could not focus "${text}":\n${await frame()}`);
  };

  const requests = (command: string) =>
    calls.filter(([name]) => name === command).map(([, input]) => input);

  return { repo, root, frame, waitFor, press, choose, requests, dockerCalls };
};

const prose = (frame: string) => frame.replaceAll(/\s+/g, ' ');

test("says when Docker isn't running and asks Docker nothing else", async () => {
  const view = await openProxy({ docker: false });

  expect(prose(await view.waitFor("Docker isn't running"))).toContain('press r to check again');
  expect(view.dockerCalls).toEqual([]);
});

test("lists each worktree's name and services, what serves them, and routes nothing serves", async () => {
  const view = await openProxy();
  const frame = await view.waitFor('Orphaned routes');

  expect(frame).toMatch(/Proxy\s+running/);
  expect(frame).toContain('Dashboard http://proxy.visor.localhost/dashboard/');
  expect(frame).toMatch(/hosted\s+ap-1\s+running\s+host/);
  expect(frame).toMatch(/http:\/\/ap-1\.api\.shop\.localhost\s+api\s+managed/);
  expect(frame).toMatch(/http:\/\/ap-1\.app\.shop\.localhost\s+app\s+stopped/);
  expect(frame).toMatch(/box\s+ap-2\s+stopped\s+dev container/);
  expect(frame).toMatch(/http:\/\/ap-3\.app\.shop\.localhost\s+app\s+terminal run/);
  expect(frame).toMatch(/shop\s+no name yet\s+stopped\s+host/);
  expect(frame).toMatch(/plain\s+ap-4\s+status unknown/);

  const lines = frame.split('\n');
  const stale = lines.findIndex((line) => line.includes('Stale routes from hosted'));

  expect(lines[stale + 1]).toContain('http://ap-1.app.shop.localhost');
  expect(lines[stale + 2]).toContain('Orphaned routes from deleted');
  expect(frame).not.toContain('routes from plain');
  expect(frame).toContain('Orphaned routes from deleted');
  expect(frame).toContain('http://gone.api.shop.localhost');
  expect(frame).toContain("Another repository's worktree:");
  expect(frame).toContain('http://ap-9.api.shop.localhost');
  expect(frame).not.toContain('No worktree routes yet');
});

test('lists worktrees no run has named yet, before the proxy exists', async () => {
  const view = await openProxy({ routed: false, proxy: '' });
  const frame = await view.waitFor('Start the proxy');

  expect(frame).toMatch(/Proxy\s+not created/);
  expect(frame).toMatch(/hosted\s+no name yet/);
  expect(frame).toMatch(/side\s+no name yet\s+stopped\s+host\s+\S+\s+api\s+stopped/);
});

test('asks before stopping the proxy, since every worktree loses its names', async () => {
  const view = await openProxy();

  await view.choose('Stop the proxy…');
  expect(prose(await view.waitFor('Stop the proxy?'))).toContain(
    'Every worktree loses its .localhost names',
  );
  view.press('y');

  const frame = await view.waitFor('Proxy stopped.');

  expect(view.dockerCalls).toContainEqual(['stop', 'visor-managed-proxy']);
  expect(frame).toMatch(/Proxy\s+stopped/);
  expect(frame).toContain('Start the proxy');
});

test('explains a port 80 collision when the proxy cannot start', async () => {
  const view = await openProxy({ proxy: 'exited', portInUse: true });

  await view.choose('Start the proxy');

  expect(prose(await view.waitFor('Port 80 is already in use'))).toContain('lsof -nP -iTCP:80');
});

test('stops a host worktree and starts the services it ran again', async () => {
  const view = await openProxy();
  const hosted = join(view.root, 'hosted');

  await view.choose('hosted');
  await view.choose('Stop its services');
  await view.waitFor('Stopped hosted.');
  await view.choose('Start its services');
  await view.waitFor('Started hosted.');

  expect(view.requests('stop')).toEqual([{ workspace: hosted, services: undefined }]);
  expect(view.requests('start')).toEqual([{ workspace: hosted, services: ['api'] }]);
});

test("starts a stopped dev container worktree with the repository's services", async () => {
  const view = await openProxy();

  await view.choose('box');
  await view.choose('Start its services');

  expect(await view.waitFor('Started box.')).toContain('http://ap-2.api.shop.localhost');
  expect(view.requests('start')).toEqual([
    { workspace: join(view.root, 'box'), services: ['api', 'app'], mode: 'container' },
  ]);
});

test('removes routes no worktree claims after asking', async () => {
  const view = await openProxy();

  await view.choose('Orphaned routes from deleted');
  expect(prose(await view.waitFor('Remove these routes?'))).toContain('deleted is gone');
  view.press('y');

  const frame = await view.waitFor('Removed the routes.');

  expect(frame).not.toContain('Orphaned routes');
  expect(await readdir(routeDirectory())).not.toContain(`${'f'.repeat(20)}.api.yaml`);
  expect(await readdir(routeDirectory())).toContain(`${'e'.repeat(20)}.api.yaml`);
});

test('starts and stops one service of a host worktree, keeping the rest', async () => {
  const view = await openProxy();
  const hosted = join(view.root, 'hosted');

  await view.choose('http://ap-1.app.shop.localhost');
  await view.choose('Start it');
  await view.waitFor('Started app.');
  await view.choose('Back');
  await view.choose('http://ap-1.api.shop.localhost');
  await view.choose('Stop it');
  await view.waitFor('Stopped api.');

  expect(view.requests('start')).toEqual([{ workspace: hosted, services: ['api', 'app'] }]);
  expect(view.requests('stop')).toEqual([{ workspace: hosted, services: ['api'] }]);
});

test('sends a service a terminal run serves back to that terminal', async () => {
  const view = await openProxy();

  await view.choose('http://ap-3.app.shop.localhost');

  const frame = prose(await view.waitFor('A terminal run serves it'));

  expect(frame).toContain(`(process ${process.pid}). Stop it there.`);
  expect(frame).toContain('Open it');
  expect(frame.split('Stop it')).toHaveLength(2);
});
