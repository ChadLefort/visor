import { afterEach, describe, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { execa } from 'execa';

import type { ManagedProvider } from '../provider';
import { saveRouting } from '../proxy/proxy';
import { containerCommand, containerExec, containerFiles, isContainer } from './container';
import type { ContainerRun } from './run';

const originalEnv = { ...process.env };

const folders: string[] = [];

const fixture = async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'managed-container-'));

  folders.push(workspace);
  process.env['XDG_CONFIG_HOME'] = join(workspace, 'config');
  await execa('git', ['init', '-b', 'main', workspace]);

  return workspace;
};

const provider: ManagedProvider = {
  name: 'fixture',
  services: [{ id: 'web', kind: 'client', dependencies: [], setupFiles: [] }],
  launches: () => [],
  container: () => ({
    compose: { services: {} },
    ports: { web: 3000 },
    initialize: ['true'],
    launches: () => [{ service: 'web', command: 'node', args: ['server.js'] }],
  }),
};

const fakeDocker = () =>
  mock<ContainerRun>(async (_command, args) => ({
    stdout: args[0] === 'inspect' ? '{}' : args.includes('port') ? '127.0.0.1:49152\n' : '',
    exitCode: 0,
  }));

afterEach(async () => {
  restoreEnv(originalEnv);
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

describe('container managed lifecycle', () => {
  it('isolates projects and preserves mode after removing only owned resources', async () => {
    const workspace = await fixture();
    const other = await fixture();
    const run = fakeDocker();
    const files = await containerFiles(workspace);

    expect(files.project).toMatch(/^visor-devcontainer-[0-9a-f]{20}$/);
    expect((await containerFiles(other)).project).not.toBe(files.project);
    await containerCommand(provider, workspace, 'prepare', [], run);

    const result = await containerCommand(provider, workspace, 'start', ['web'], run);

    expect(result).toEqual({
      services: [{ service: 'web', port: 49152, origin: 'http://127.0.0.1:49152' }],
      container: { project: files.project },
    });

    const count = run.mock.calls.length;

    expect(await containerCommand(provider, workspace, 'start', ['web'], run)).toEqual(result);
    expect(
      run.mock.calls.slice(count).every(([, args]) => args.includes('exec') || args[0] === 'ps'),
    ).toBe(true);
    expect(await containerCommand(provider, workspace, 'stop', [], run)).toEqual({ stopped: 1 });
    expect(run.mock.calls.at(-1)?.[1]).toEqual([
      'compose',
      '--project-name',
      files.project,
      '--file',
      files.compose,
      'stop',
    ]);
    expect(JSON.parse(await readFile(files.state, 'utf8')).initialized).toBe(true);
    expect(await isContainer(workspace)).toBe(true);
    expect(await containerCommand(provider, workspace, 'status', [], run)).toEqual<unknown>({
      running: false,
      services: [],
      container: { project: files.project },
    });
    // Every call is about this stack: by name, or the label filter that checks nobody else owns it.
    expect(
      run.mock.calls.every(
        ([, args]) =>
          args[2] === files.project ||
          args[3] === `label=com.docker.compose.project=${files.project}`,
      ),
    ).toBe(true);
    expect(await containerCommand(provider, workspace, 'remove', [], run)).toEqual({
      removed: true,
    });
    expect(run.mock.calls.at(-1)?.[1].slice(-3)).toEqual(['down', '--volumes', '--remove-orphans']);
    expect(JSON.parse(await readFile(files.state, 'utf8')).initialized).toBe(false);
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
      JSON.parse(await readFile((await containerFiles(workspace)).state, 'utf8')).initialized,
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
    expect(await isContainer(workspace)).toBe(true);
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
  const files = await containerFiles(workspace);
  const run = fakeDocker();

  await writeFile(join(dirname(files.state), 'managed.json'), JSON.stringify({ services: [] }));
  await expect(containerCommand(provider, workspace, 'prepare', [], run)).rejects.toThrow(
    'already ran on the host',
  );
  expect(run).not.toHaveBeenCalled();
  expect(await isContainer(workspace)).toBe(false);
});

it('reuses initialized volumes on start after stop and only passes credentials to install', async () => {
  const workspace = await fixture();
  const run = fakeDocker();
  const home = await mkdtemp(join(tmpdir(), 'managed-home-'));

  folders.push(home);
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
      compose: { services: {} },
      ports: { web: 3000 },
      install: ['npm', 'ci'],
      initialize: ['seed'],
      refresh: ['sync-auth'],
      launches: () => [],
    }),
  };

  run.mockImplementation(async (command, args) => ({
    stdout:
      command === 'gh' ? 'private-test-token' : args.includes('port') ? '127.0.0.1:49152' : '',
    exitCode: 0,
  }));
  await containerCommand(installing, workspace, 'prepare', [], run);
  await containerCommand(installing, workspace, 'stop', [], run);
  await containerCommand(installing, workspace, 'start', ['web'], run);

  expect(run.mock.calls.filter(([, args]) => args.includes('ci'))).toHaveLength(1);
  expect(run.mock.calls.filter(([, args]) => args.includes('seed'))).toHaveLength(1);
  expect(run.mock.calls.filter(([, args]) => args.includes('up'))).toHaveLength(2);
  // Install and seed once; the refresh after every bring-up, since the emulator forgets its users.
  expect(run.mock.calls.filter(([, args]) => args.includes('sync-auth'))).toHaveLength(2);

  const installs = run.mock.calls.filter(([, , options]) => options?.input);

  expect(installs).toHaveLength(1);
  // Only the login lines for its registries go, through stdin: gh's token, then ~/.npmrc's, then
  // GitHub Packages from gh.
  expect(installs[0]?.[2]?.input).toBe(
    'private-test-token\n//npm.fontawesome.com/:_authToken=fa-test-token\n//npm.pkg.github.com/:_authToken=private-test-token\n',
  );

  for (const secret of ['private-test-token', 'fa-test-token'])
    expect(
      JSON.stringify(
        run.mock.calls.map(([command, args, options]) => [command, args, options?.env]),
      ),
    ).not.toContain(secret);

  restoreEnv(originalEnv);

  const files = await containerFiles(workspace);

  expect(await readFile(files.compose, 'utf8')).not.toContain('private-test-token');
  expect(await readFile(files.state, 'utf8')).not.toContain('private-test-token');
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
  const files = await containerFiles(workspace);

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

    const result = await containerCommand(
      routedProvider,
      workspace,
      'start',
      ['web'],
      run,
      'proj-5011',
    );

    expect(result).toMatchObject({
      container: { project: files.project },
      services: [
        {
          service: 'web',
          port: 49152,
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

  const files = await containerFiles(workspace);

  expect(files.project).toBe('visor-devcontainer-proj-7');
  await containerCommand(provider, workspace, 'prepare', [], run);
  expect(JSON.parse(await readFile(files.state, 'utf8')).project).toBe('visor-devcontainer-proj-7');

  const other = await fixture();
  const taken = fakeDocker();

  taken.mockImplementation(async (_command, args) => ({
    stdout: args.includes('--filter') ? '/elsewhere/managed-compose.json\n' : '',
    exitCode: 0,
  }));
  await saveRouting(other, 'proj-7', '/source/site');
  await expect(containerCommand(provider, other, 'prepare', [], taken)).rejects.toThrow(
    'Another worktree already runs visor-devcontainer-proj-7',
  );
});

describe('a pi- project while it has containers or volumes', () => {
  const legacy = async (has: { containers?: boolean; volumes?: boolean }) => {
    const workspace = await fixture();

    await saveRouting(workspace, 'proj-7', '/source/site');

    const files = await containerFiles(workspace);

    await writeFile(
      files.state,
      JSON.stringify({ initialized: true, services: [], project: 'pi-proj-7' }),
    );

    const run = mock<ContainerRun>(async (_command, args) => {
      const legacyFilter = args.includes('label=com.docker.compose.project=pi-proj-7');

      if (args[0] === 'volume')
        return { stdout: legacyFilter && has.volumes ? 'pi-proj-7_cache\n' : '', exitCode: 0 };

      if (args[0] === 'ps' && legacyFilter && has.containers)
        return {
          stdout: args.includes('--quiet') ? '1a2b\n' : `1a2b\t${files.workspace}\n`,
          exitCode: 0,
        };

      return { stdout: '', exitCode: 0 };
    });

    return { workspace, files, run };
  };

  it.each([
    ['containers', { containers: true }],
    ['volumes', { volumes: true }],
  ])('keeps its pi- project while it has %s', async (_case, has) => {
    const { workspace, files, run } = await legacy(has);

    expect(await containerCommand(provider, workspace, 'status', [], run)).toMatchObject({
      container: { project: 'pi-proj-7' },
    });
    expect(JSON.parse(await readFile(files.state, 'utf8')).project).toBe('pi-proj-7');
  });

  it('takes the new name and saves it once its containers and volumes are gone', async () => {
    const { workspace, files, run } = await legacy({});

    expect((await containerFiles(workspace)).project).toBe('pi-proj-7');
    expect(await containerCommand(provider, workspace, 'status', [], run)).toMatchObject({
      container: { project: 'visor-devcontainer-proj-7' },
    });
    expect(JSON.parse(await readFile(files.state, 'utf8'))).toMatchObject({
      initialized: true,
      project: 'visor-devcontainer-proj-7',
    });
    expect((await containerFiles(workspace)).project).toBe('visor-devcontainer-proj-7');
    expect(run).toHaveBeenCalledWith('docker', [
      'ps',
      '--all',
      '--filter',
      'label=com.docker.compose.project=visor-devcontainer-proj-7',
      '--format',
      '{{.ID}}\t{{.Label "pi.workspace"}}',
    ]);
  });
});

it("returns the plan's notes with a started stack, for the agent", async () => {
  const workspace = await fixture();

  const noted: ManagedProvider = {
    ...provider,
    container: () => ({
      compose: { services: {} },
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

it.each(['prepare', 'start'] as const)(
  'requires a host for %s before Docker, when its provider has hosts',
  async (command) => {
    const workspace = await fixture();
    const run = fakeDocker();

    await expect(
      containerCommand(
        { ...provider, name: 'bookshop', hosts: { domain: 'example', services: {} } },
        workspace,
        command,
        [],
        run,
      ),
    ).rejects.toThrow('requires a host');
    expect(run).not.toHaveBeenCalled();
  },
);

const ownershipRunner = () => {
  let owner = '';

  const run = mock<ContainerRun>(async (command, args) => {
    if (args[0] === 'ps' && args.includes('--format'))
      return { stdout: owner ? `container\t${owner}\n` : '', exitCode: 0 };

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
      // Keep the first preparation in flight while the competing call acquires the project lock.
      await new Promise((resolve) => setTimeout(resolve, 30));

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

    await saveRouting(first, 'same-host');
    await saveRouting(second, 'same-host');
    await containerCommand(owned, first, 'prepare', [], run);

    const compose = JSON.parse(await readFile((await containerFiles(first)).compose, 'utf8'));

    for (const service of Object.values(compose.services) as { labels: Record<string, string> }[])
      expect(service.labels['pi.workspace']).toBe(await realpath(first));

    await containerCommand(owned, first, 'remove', [], run);
    await containerCommand(owned, second, 'prepare', [], run);

    for (const command of ['prepare', 'start', 'stop', 'remove', 'exec'] as const) {
      run.mockClear();
      await expect(
        command === 'exec'
          ? containerExec(owned, first, ['true'], '.', run)
          : containerCommand(owned, first, command, [], run),
      ).rejects.toThrow('Another worktree already runs visor-devcontainer-same-host');
      expect(run.mock.calls.every(([, args]) => args[0] === 'ps')).toBe(true);
    }
  },
);

it.each([false, true])(
  'serializes competing prepares by project (devcontainer=%s)',
  async (devcontainer) => {
    const first = await fixture();
    const second = await fixture();
    const run = ownershipRunner();
    const owned = ownedProvider(devcontainer);

    await saveRouting(first, 'same-host');
    await saveRouting(second, 'same-host');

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
      compose: { services: {} },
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
