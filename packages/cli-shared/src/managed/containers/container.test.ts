import { afterAll, afterEach, beforeAll, describe, expect, it, mock } from 'bun:test';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { eventually } from '@visor/testing/eventually.fixture';
import { execa } from 'execa';

import type { ManagedProvider } from '../provider';
import { readRouting, saveRouting } from '../proxy/proxy';
import { workspaceFiles } from '../workspace-files';
import { savedMode } from '../workspaces/saved-mode';
import { containerCommand, containerExec } from './container';
import type { ContainerRun } from './run';

const originalEnv = { ...process.env };

const directories: string[] = [];

let template: string;

beforeAll(async () => {
  template = await mkdtemp(join(tmpdir(), 'managed-container-template-'));
  await execa('git', ['init', '-b', 'main', template]);
});

afterAll(() => rm(template, { recursive: true, force: true }));

const fixture = async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'managed-container-'));

  directories.push(workspace);
  process.env['XDG_CONFIG_HOME'] = join(workspace, 'config');
  await cp(template, workspace, { recursive: true });

  return workspace;
};

const provider: ManagedProvider = {
  name: 'fixture',
  services: [{ id: 'web', kind: 'client', dependencies: [], setupFiles: [] }],
  launches: () => [],
  container: () => ({
    compose: { services: { workspace: {} } },
    ports: { web: 3000 },
    initialize: ['true'],
    launches: () => [{ service: 'web', command: 'node', args: ['server.js'] }],
  }),
};

const proxyCall = (args: string[]) =>
  args[0] === 'info' || args.some((arg) => arg.includes('visor-managed-proxy'));

const sameNameAs = async (workspace: string, host: string) => {
  const routing = await saveRouting(workspace, host, '/source/site');
  const path = (await workspaceFiles(workspace)).routing;

  await writeFile(path, JSON.stringify({ ...JSON.parse(await readFile(path, 'utf8')), host }));

  return { ...routing, host };
};

const savedProject = async (workspace: string) =>
  JSON.parse(await readFile((await workspaceFiles(workspace)).container, 'utf8')).project;

const fakeDocker = () =>
  mock<ContainerRun>(async (_command, args) => ({
    stdout: args[0] === 'inspect' ? '{}' : args.includes('port') ? '127.0.0.1:49152\n' : '',
    exitCode: 0,
  }));

afterEach(async () => {
  restoreEnv(originalEnv);
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('container managed lifecycle', () => {
  it('isolates projects and preserves mode after removing only owned resources', async () => {
    const workspace = await fixture();
    const other = await fixture();
    const run = fakeDocker();
    const files = await workspaceFiles(workspace);

    await containerCommand(provider, workspace, 'prepare', [], run);
    await containerCommand(provider, other, 'prepare', [], fakeDocker());

    const project = await savedProject(workspace);

    expect(project).toMatch(/^visor-devcontainer-[0-9a-f]{20}$/);
    expect(await savedProject(other)).not.toBe(project);

    const result = await containerCommand(provider, workspace, 'start', ['web'], run);

    expect(result).toEqual({
      services: [
        {
          service: 'web',
          port: 49_152,
          origin: expect.stringMatching(/^http:\/\/main\.web\.managed-container-\w+\.localhost$/),
        },
      ],
      container: { project },
    });

    const count = run.mock.calls.length;

    expect(await containerCommand(provider, workspace, 'start', ['web'], run)).toEqual(result);
    expect(
      run.mock.calls
        .slice(count)
        .every(([, args]) => args.includes('exec') || args[0] === 'ps' || proxyCall(args)),
    ).toBe(true);
    expect(await containerCommand(provider, workspace, 'stop', [], run)).toEqual({ stopped: 1 });
    expect(run.mock.calls.at(-1)?.[1]).toEqual([
      'compose',
      '--project-name',
      project,
      '--file',
      files.compose,
      'stop',
    ]);
    expect(JSON.parse(await readFile(files.container, 'utf8')).initialized).toBe(true);
    expect(await savedMode(workspace)).toBe('container');
    expect(await containerCommand(provider, workspace, 'status', [], run)).toEqual<unknown>({
      running: false,
      services: [],
      container: { project },
    });
    expect(
      run.mock.calls.every(
        ([, args]) =>
          args[2] === project ||
          args[3] === `label=com.docker.compose.project=${project}` ||
          proxyCall(args),
      ),
    ).toBe(true);
    expect(await containerCommand(provider, workspace, 'remove', [], run)).toEqual({
      removed: true,
    });
    expect(run.mock.calls.at(-1)?.[1].slice(-3)).toEqual(['down', '--volumes', '--remove-orphans']);
    expect(JSON.parse(await readFile(files.container, 'utf8')).initialized).toBe(false);
  });

  it('cleans partial startup failures and leaves a retriable workspace', async () => {
    const workspace = await fixture();
    const run = fakeDocker();

    let failed = false;

    run.mockImplementation(async (_command, args) => {
      if (!failed && args.includes('up')) {
        failed = true;
        throw new Error('unavailable');
      }

      return {
        stdout: args[0] === 'inspect' ? '{}' : args.includes('port') ? '127.0.0.1:49152\n' : '',
        exitCode: 0,
      };
    });
    await expect(containerCommand(provider, workspace, 'prepare', [], run)).rejects.toThrow(
      'unavailable',
    );
    expect(run.mock.calls.at(-1)?.[1]).toContain('stop');
    expect(
      JSON.parse(await readFile((await workspaceFiles(workspace)).container, 'utf8')).initialized,
    ).toBe(false);
    await expect(containerCommand(provider, workspace, 'prepare', [], run)).resolves.toEqual({
      prepared: true,
    });
  });

  it('rejects unknown services before starting Docker and keeps failed cleanup discoverable', async () => {
    const workspace = await fixture();
    const run = fakeDocker();

    await expect(containerCommand(provider, workspace, 'start', ['unknown'], run)).rejects.toThrow(
      'Unknown service',
    );
    expect(run).not.toHaveBeenCalled();
    await containerCommand(provider, workspace, 'prepare', [], run);
    run.mockRejectedValueOnce(new Error('Docker down'));
    await expect(containerCommand(provider, workspace, 'stop', [], run)).rejects.toThrow(
      'Docker down',
    );
    expect(await savedMode(workspace)).toBe('container');
  });

  it('requires stop before changing a running service set', async () => {
    const workspace = await fixture();
    const run = fakeDocker();

    await containerCommand(provider, workspace, 'start', ['web'], run);
    await expect(containerCommand(provider, workspace, 'start', [], run)).rejects.toThrow(
      'Stop this container',
    );
  });
});

it('does not replace a host-managed workspace', async () => {
  const workspace = await fixture();
  const files = await workspaceFiles(workspace);
  const run = fakeDocker();

  await writeFile(files.state, JSON.stringify({ services: [] }));
  await expect(containerCommand(provider, workspace, 'prepare', [], run)).rejects.toThrow(
    'already ran on the host',
  );
  expect(run).not.toHaveBeenCalled();
  expect(await savedMode(workspace)).toBeUndefined();
});

it('reuses initialized volumes on start after stop and only passes credentials to install', async () => {
  const workspace = await fixture();
  const run = fakeDocker();
  const home = await mkdtemp(join(tmpdir(), 'managed-home-'));

  directories.push(home);
  await writeFile(
    join(home, '.npmrc'),
    '//npm.fontawesome.com/:_authToken=fa-test-token\n//registry.other.test/:_authToken=other-test-token\n',
  );
  // The repository names the registries it installs from; a login for any other stays home.
  await writeFile(
    join(workspace, '.npmrc'),
    '@fortawesome:registry=https://npm.fontawesome.com/\n@owner:registry=https://npm.pkg.github.com\n',
  );
  process.env['HOME'] = home;

  const installing: ManagedProvider = {
    ...provider,
    container: () => ({
      compose: { services: { workspace: {} } },
      ports: { web: 3000 },
      install: ['npm', 'ci'],
      initialize: ['seed'],
      refresh: ['sync-auth'],
      launches: () => [],
    }),
  };

  run.mockImplementation(async (command, args) => ({
    stdout:
      command === 'gh'
        ? 'private-test-token'
        : args.includes('port')
          ? '127.0.0.1:49152'
          : args[0] === 'inspect'
            ? '{}'
            : '',
    exitCode: 0,
  }));
  await containerCommand(installing, workspace, 'prepare', [], run);
  await containerCommand(installing, workspace, 'stop', [], run);
  await containerCommand(installing, workspace, 'start', ['web'], run);

  expect(run.mock.calls.filter(([, args]) => args.includes('ci'))).toHaveLength(1);
  expect(run.mock.calls.filter(([, args]) => args.includes('seed'))).toHaveLength(1);
  expect(run.mock.calls.filter(([, args]) => args.includes('up'))).toHaveLength(2);
  expect(run.mock.calls.filter(([, args]) => args.includes('sync-auth'))).toHaveLength(2);

  const installs = run.mock.calls.filter(([, , options]) => options?.input);

  expect(installs).toHaveLength(1);
  expect(installs[0]?.[2]?.input).toBe(
    'private-test-token\n//npm.fontawesome.com/:_authToken=fa-test-token\n//npm.pkg.github.com/:_authToken=private-test-token\n',
  );

  for (const secret of ['private-test-token', 'fa-test-token']) {
    expect(
      JSON.stringify(
        run.mock.calls.map(([command, args, options]) => [command, args, options?.env]),
      ),
    ).not.toContain(secret);
  }

  restoreEnv(originalEnv);

  const files = await workspaceFiles(workspace);

  expect(await readFile(files.compose, 'utf8')).not.toContain('private-test-token');
  expect(await readFile(files.container, 'utf8')).not.toContain('private-test-token');
});

it("exec runs a host workspace's command in its checkout, keeping cwd and the exit code", async () => {
  const workspace = await fixture();
  const run = fakeDocker();
  const marker = ['sh', '-c', 'test -f marker || exit 7'];

  await mkdir(join(workspace, 'apps', 'web'), { recursive: true });
  await writeFile(join(workspace, 'apps', 'web', 'marker'), '');

  expect(await containerExec(provider, workspace, marker, 'apps/web', run)).toBe(0);
  expect(await containerExec(provider, workspace, marker, '.', run)).toBe(7);
  expect(run).not.toHaveBeenCalled();
});

it('exec requires a running container and preserves cwd, argv and the command exit code', async () => {
  const workspace = await fixture();
  const run = fakeDocker();
  const argv = ['node', '-e', 'console.log("$HOME; \'quoted\'")', 'with spaces'];

  await containerCommand(provider, workspace, 'prepare', [], run);
  await expect(containerExec(provider, workspace, argv, '.', run)).rejects.toThrow('not running');
  run.mockImplementation(async (_command, args, options) => ({
    stdout:
      args[0] === 'ps'
        ? `container-id\t${await realpath(workspace)}`
        : args.includes('ps')
          ? 'container-id'
          : '',
    exitCode: options?.stream ? 37 : 0,
  }));

  expect(await containerExec(provider, workspace, argv, 'apps/web', run)).toBe(37);
  expect(run.mock.calls.at(-1)?.[1].slice(5)).toEqual([
    'exec',
    '-T',
    '-w',
    '/workspace/apps/web',
    'workspace',
    'bash',
    '-c',
    expect.any(String),
    'managed-exec',
    '',
    ...argv,
  ]);
  expect(run.mock.calls.at(-1)?.[2]).toEqual({ stream: true, heartbeat: true });
});

it('persists host routing through start, status, stop and restart with real fallback ports', async () => {
  const workspace = await fixture();
  const run = fakeDocker();
  const files = await workspaceFiles(workspace);

  const routedProvider: ManagedProvider = {
    ...provider,
    container: () => ({
      compose: { services: { workspace: {} } },
      ports: { web: 3000 },
      initialize: ['true'],
      launches: () => [],
    }),
  };

  process.env['XDG_CONFIG_HOME'] = join(workspace, 'config');

  try {
    await containerCommand(routedProvider, workspace, 'prepare', [], run);

    const project = await savedProject(workspace);

    const result = await containerCommand(
      routedProvider,
      workspace,
      'start',
      ['web'],
      run,
      'proj-5011',
    );

    expect(result).toMatchObject({
      container: { project },
      services: [
        {
          service: 'web',
          port: 49_152,
          origin: expect.stringMatching(/^http:\/\/proj-5011.web\..*\.localhost$/),
        },
      ],
    });
    expect(await containerCommand(routedProvider, workspace, 'status', [], run)).toEqual<unknown>({
      ...result,
      running: true,
    });
    expect(await containerCommand(routedProvider, workspace, 'start', ['web'], run)).toEqual(
      result,
    );
    expect(
      JSON.parse(await readFile(files.compose, 'utf8')).services.workspace.labels,
    ).toMatchObject({
      'traefik.enable': 'true',
    });
    await containerCommand(routedProvider, workspace, 'stop', [], run);
    expect(await containerCommand(routedProvider, workspace, 'start', ['web'], run)).toEqual(
      result,
    );
    await containerCommand(routedProvider, workspace, 'remove', [], run);
    expect(
      run.mock.calls.some(([, args]) => args[0] === 'stop' && args[1] === 'visor-managed-proxy'),
    ).toBe(false);
  } finally {
    restoreEnv(originalEnv);
  }
});

it('names a stack for its URL name, keeps that name, and refuses one another worktree runs', async () => {
  const workspace = await fixture();
  const run = fakeDocker();

  await saveRouting(workspace, 'proj-7', '/source/site');

  await containerCommand(provider, workspace, 'prepare', [], run);
  expect(await savedProject(workspace)).toBe('visor-devcontainer-site-proj-7');

  const other = await fixture();
  const taken = fakeDocker();

  taken.mockImplementation(async (_command, args) => ({
    stdout: args.includes('--filter') ? '/elsewhere/managed-compose.json\n' : '',
    exitCode: 0,
  }));
  await saveRouting(other, 'proj-7', '/source/site');
  await expect(containerCommand(provider, other, 'prepare', [], taken)).rejects.toThrow(
    'Another worktree already runs visor-devcontainer-site-proj-7',
  );
});

it("returns the plan's notes with a started stack, for the agent", async () => {
  const workspace = await fixture();

  const noted: ManagedProvider = {
    ...provider,
    container: () => ({
      compose: { services: { workspace: {} } },
      ports: { web: 3000 },
      initialize: ['seed'],
      notes: ['Sign in with `password`.'],
      launches: () => [],
    }),
  };

  expect(await containerCommand(noted, workspace, 'start', ['web'], fakeDocker())).toMatchObject({
    notes: ['Sign in with `password`.'],
  });
});

it('starts a stack on its ports with a note when the proxy cannot start, unless its names are fixed', async () => {
  const workspace = await fixture();
  const run = fakeDocker();

  run.mockImplementation(async (_command, args) => {
    if (args[0] === 'start' && args[1] === 'visor-managed-proxy') {
      throw new Error('port 80 is taken');
    }

    return {
      stdout: args[0] === 'inspect' ? '{}' : args.includes('port') ? '127.0.0.1:49152\n' : '',
      exitCode: 0,
    };
  });

  expect(await containerCommand(provider, workspace, 'start', ['web'], run)).toMatchObject({
    services: [{ service: 'web', port: 49_152, origin: 'http://127.0.0.1:49152' }],
    notes: [expect.stringContaining('port 80 is taken')],
  });

  const other = await fixture();

  await expect(
    containerCommand(
      { ...provider, hosts: { domain: 'example', services: {} } },
      other,
      'start',
      ['web'],
      run,
    ),
  ).rejects.toThrow('port 80 is taken');
});

it('names the worktree it prepares, so a provider with fixed names needs no host', async () => {
  const workspace = await fixture();

  await containerCommand(
    { ...provider, name: 'bookshop', hosts: { domain: 'example', services: {} } },
    workspace,
    'prepare',
    [],
    fakeDocker(),
  );

  expect(await readRouting(workspace)).toMatchObject({ host: 'main', automatic: true });
});

const ownershipRunner = (whileUp: (owner: string) => Promise<unknown> = async () => undefined) => {
  let owner = '';

  const run = mock<ContainerRun>(async (command, args) => {
    if (args[0] === 'ps' && args.includes('--format')) {
      return { stdout: owner ? `container\t${owner}\n` : '', exitCode: 0 };
    }

    if (args.includes('up')) {
      const path =
        command === 'docker'
          ? args[args.indexOf('--file') + 1]
          : args[args.indexOf('--config') + 1];

      if (!path) throw new Error('Missing generated configuration');

      const config = JSON.parse(await readFile(path, 'utf8'));

      const compose =
        command === 'docker'
          ? config
          : JSON.parse(await readFile(config.dockerComposeFile, 'utf8'));

      owner = compose.services.workspace.labels['pi.workspace'];
      await whileUp(owner);

      return {
        stdout: JSON.stringify({ outcome: 'success', containerId: 'container' }),
        exitCode: 0,
      };
    }

    if (args.includes('down')) owner = '';

    return { stdout: '', exitCode: 0 };
  });

  return run;
};

const ownedProvider = (devcontainer: boolean): ManagedProvider => ({
  ...provider,
  container: devcontainer
    ? 'devcontainer'
    : () => ({
        compose: { services: { workspace: {}, db: {}, firebase: {} } },
        ports: {},
        initialize: ['true'],
        launches: () => [],
      }),
});

it.each([false, true])(
  'refuses stale state after another worktree takes its name (devcontainer=%s)',
  async (devcontainer) => {
    const first = await fixture();
    const second = await fixture();
    const run = ownershipRunner();
    const owned = ownedProvider(devcontainer);

    await saveRouting(first, 'same-host', '/source/site');
    await sameNameAs(second, 'same-host');
    await containerCommand(owned, first, 'prepare', [], run);

    const compose = JSON.parse(await readFile((await workspaceFiles(first)).compose, 'utf8'));

    for (const service of Object.values<{ labels: Record<string, string> }>(compose.services)) {
      expect(service.labels['pi.workspace']).toBe(await realpath(first));
    }

    await containerCommand(owned, first, 'remove', [], run);
    await containerCommand(owned, second, 'prepare', [], run);

    for (const command of ['prepare', 'start', 'stop', 'remove', 'exec'] as const) {
      run.mockClear();
      await expect(
        command === 'exec'
          ? containerExec(owned, first, ['true'], '.', run)
          : containerCommand(owned, first, command, [], run),
      ).rejects.toThrow('Another worktree already runs visor-devcontainer-site-same-host');
      expect(run.mock.calls.every(([, args]) => args[0] === 'ps')).toBe(true);
    }
  },
);

it.each([false, true])(
  'serializes competing prepares by project (devcontainer=%s)',
  async (devcontainer) => {
    const first = await fixture();
    const second = await fixture();
    const owned = ownedProvider(devcontainer);

    const competitor = {
      [await realpath(first)]: (await workspaceFiles(second)).container,
      [await realpath(second)]: (await workspaceFiles(first)).container,
    };

    const run = ownershipRunner((owner) =>
      eventually(() => existsSync(`${competitor[owner]}.lock`)),
    );

    await saveRouting(first, 'same-host', '/source/site');
    await sameNameAs(second, 'same-host');

    const results = await Promise.allSettled([
      containerCommand(owned, first, 'prepare', [], run),
      containerCommand(owned, second, 'prepare', [], run),
    ]);

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(({ status }) => status === 'rejected')).toHaveLength(1);
    expect(run.mock.calls.filter(([, args]) => args.includes('up'))).toHaveLength(1);
  },
);

it.each(['', '/another/worktree'])(
  'refuses a project with even one foreign or unlabeled container (%s)',
  async (label) => {
    const workspace = await fixture();
    const run = fakeDocker();

    await containerCommand(provider, workspace, 'prepare', [], run);
    run.mockResolvedValue({
      stdout: `ours\t${await realpath(workspace)}\nother\t${label}\n`,
      exitCode: 0,
    });
    await expect(containerCommand(provider, workspace, 'remove', [], run)).rejects.toThrow(
      'Refusing to change it',
    );
  },
);

it('supplies dependencies to container launches before requested services', async () => {
  const workspace = await fixture();
  const run = fakeDocker();

  const launches = mock((endpoints: Array<{ service: string }>) =>
    endpoints.map(({ service }) => ({ service, command: 'node', args: [`${service}.js`] })),
  );

  const dependent: ManagedProvider = {
    ...provider,
    services: [
      ...provider.services.map((service) => ({ ...service, dependencies: ['api'] })),
      { id: 'api', kind: 'api', dependencies: [], setupFiles: [] },
    ],
    container: () => ({
      compose: { services: { workspace: {} } },
      ports: { web: 3000, api: 3001 },
      initialize: ['true'],
      launches,
    }),
  };

  await containerCommand(dependent, workspace, 'start', ['web'], run);
  expect(launches.mock.calls[0][0].map(({ service }) => service)).toEqual(['api', 'web']);

  const commands = run.mock.calls
    .filter(([, args]) => args.includes('-d') && args.includes('exec'))
    .map(([, args]) => args.at(-1));

  expect(commands[0]).toContain('api.js');
  expect(commands[1]).toContain('web.js');
});
