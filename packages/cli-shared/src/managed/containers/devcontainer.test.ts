import { afterEach, expect, it, mock } from 'bun:test';

import { restoreEnv } from '@visor/cli-shared/env.fixture';

import type { ContainerRun } from './run';

const originalEnv = { ...process.env };

// The proxy check asks Traefik over HTTP; tests answer for it without touching port 80.
const actualHttp = { ...(await import('node:http')) };

await mock.module('node:http', async () => {
  const { EventEmitter: Emitter } = await import('node:events');

  return {
    ...actualHttp,
    get: (_options: unknown, respond: (response: unknown) => void) => {
      const response = Object.assign(new Emitter(), {
        setEncoding: () => {},
        statusCode: 200,
      });

      queueMicrotask(() => {
        void (async () => {
          const directory = proxyDirectory();
          const files = (await readdir(directory)).filter((name) => name.endsWith('.yaml'));

          const configs = await Promise.all(
            files.map(async (name) => JSON.parse(await readFile(join(directory, name), 'utf8'))),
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
          response.emit('data', JSON.stringify({ routers, services }));
          response.emit('end');
        })();
      });

      return new Emitter();
    },
  };
});

const { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } =
  await import('node:fs/promises');

const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { execa } = await import('execa');
const { containerCommand, containerExec, containerFiles } = await import('./container');

import type { ManagedProvider } from '../provider';

const { ManagedError } = await import('../provider');
const { proxyDirectory } = await import('../proxy/proxy');

const directories: string[] = [];

const provider: ManagedProvider = {
  name: 'generic',
  container: 'devcontainer',
  launches: () => [],
  services: [{ id: 'astro-site', kind: 'client', dependencies: [], setupFiles: [] }],
};

const fixture = async (lockfile = 'package-lock.json') => {
  const workspace = await mkdtemp(join(tmpdir(), 'managed-devcontainer-'));

  directories.push(workspace);
  process.env['XDG_CONFIG_HOME'] = join(workspace, 'config');
  await execa('git', ['init', '-b', 'main', workspace]);
  await writeFile(join(workspace, lockfile), '{}');
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }));

  return workspace;
};

const fakeRunner = (configuration = {}) => {
  let running = false;

  const dockerOutput = (args: string[]) => {
    let stdout = '';

    if (args.includes('stop')) running = false;

    if (args[0] === 'ps' && !args.includes('--format')) {
      stdout = running || args.includes('--all') ? 'owned-container' : '';
    }

    if (args.includes('--services')) stdout = 'workspace\ndb';

    if (args[0] === 'port') stdout = '3000/tcp -> 127.0.0.1:49152\n';

    if (args[0] === 'inspect') stdout = args.includes('{{.Name}}') ? '/owned-container' : '{}';

    return stdout;
  };

  return mock<ContainerRun>(async (command, args, options) => {
    let stdout = '';

    if (command === 'gh') stdout = 'private-test-token';

    if (command === 'devcontainer' && args[0] === 'read-configuration') {
      stdout = JSON.stringify({ configuration });
    }

    if (command === 'devcontainer' && args[0] === 'up') {
      running = true;
      stdout = JSON.stringify({ outcome: 'success', containerId: 'owned-container' });
    }

    if (command === 'docker') stdout = dockerOutput(args);

    return { stdout, exitCode: options?.stream ? 23 : 0 };
  });
};

afterEach(async () => {
  restoreEnv(originalEnv);
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

it.each([
  ['package-lock.json', 'npm ci', 'npm'],
  ['pnpm-lock.yaml', 'pnpm install --frozen-lockfile', 'pnpm'],
  ['yarn.lock', 'yarn install --frozen-lockfile', 'yarn'],
  ['bun.lock', 'bun install --frozen-lockfile', 'bun'],
  ['bun.lockb', 'bun install --frozen-lockfile', 'bun'],
])(
  'generates a private config and runs %s installs and services in the container',
  async (lockfile, install, manager) => {
    const workspace = await fixture(lockfile);
    const run = fakeRunner();
    const files = await containerFiles(workspace);

    await containerCommand(provider, workspace, 'prepare', [], run);

    const config = JSON.parse(await readFile(files.config, 'utf8'));
    const compose = JSON.parse(await readFile(files.compose, 'utf8'));

    expect(files.config).toBe(join(await realpath(workspace), '.git/devcontainer.json'));
    expect(files.compose).toBe(join(await realpath(workspace), '.git/managed-compose.json'));
    expect(files.state).toBe(join(await realpath(workspace), '.git/managed-container.json'));
    expect(config.postCreateCommand).toContain(install);
    expect(compose.services.workspace.ports).toEqual(['127.0.0.1::3000']);
    expect(compose.services.workspace.image).toBe(
      'mcr.microsoft.com/devcontainers/typescript-node:24-bookworm@sha256:973037be1c64ff7f0b9409ae136fd7fe83718b2af30e8872ba11ac69a422eb9b',
    );
    await expect(readFile(join(workspace, 'devcontainer.json'))).rejects.toThrow();

    const started = await containerCommand(provider, workspace, 'start', ['astro-site'], run);

    expect(started).toEqual({
      services: [{ service: 'astro-site', port: 49_152, origin: 'http://127.0.0.1:49152' }],
      container: { project: files.project },
    });

    const launches = run.mock.calls.filter(
      ([command, args]) => command === 'devcontainer' && args.includes('launch'),
    );

    expect(launches).toHaveLength(1);
    expect(launches[0][1]).toEqual(expect.arrayContaining([manager, 'PORT=3000', '0.0.0.0']));
    expect(run.mock.calls.filter(([, , options]) => options?.input)).toHaveLength(1);
    expect(JSON.stringify(run.mock.calls.map(([command, args]) => [command, args]))).not.toContain(
      'private-test-token',
    );
    expect(await readFile(files.state, 'utf8')).not.toContain('private-test-token');
    expect(await readFile(files.config, 'utf8')).not.toContain('private-test-token');
    expect(await readFile(files.compose, 'utf8')).not.toContain('private-test-token');
    expect(await containerCommand(provider, workspace, 'start', ['astro-site'], run)).toEqual(
      started,
    );
    expect(run.mock.calls.filter(([, args]) => args.includes('launch'))).toHaveLength(1);
  },
);

it('keeps initialized volumes on stop, restarts quickly and removes only the owned project', async () => {
  const workspace = await fixture();
  const run = fakeRunner();
  const files = await containerFiles(workspace);

  await containerCommand(provider, workspace, 'start', ['astro-site'], run);
  expect(await containerCommand(provider, workspace, 'stop', [], run)).toEqual({ stopped: 1 });
  expect(run.mock.calls.at(-1)?.[1].at(-1)).toBe('stop');
  expect(await containerCommand(provider, workspace, 'status', [], run)).toEqual<unknown>({
    running: false,
    services: [],
    container: { project: files.project },
  });
  await containerCommand(provider, workspace, 'start', ['astro-site'], run);
  expect(run.mock.calls.filter(([, , options]) => options?.input)).toHaveLength(1);
  expect(await containerCommand(provider, workspace, 'remove', [], run)).toEqual({ removed: true });
  expect(run.mock.calls.at(-1)?.[1]).toEqual([
    'compose',
    '--project-name',
    files.project,
    '--file',
    files.compose,
    'down',
    '--volumes',
    '--remove-orphans',
  ]);
  expect(JSON.parse(await readFile(files.state, 'utf8')).initialized).toBe(false);
});

it.each(['.devcontainer/devcontainer.json', '.devcontainer.json'])(
  'uses the existing %s with unique worktree labels and Compose project names',
  async (config) => {
    const first = await fixture();
    const second = await fixture();

    const configuration = {
      dockerComposeFile: 'compose.yml',
      service: 'workspace',
      workspaceFolder: '/workspace/project',
      remoteUser: 'node',
      features: { 'ghcr.io/devcontainers/features/git:1': {} },
      customizations: { vscode: { extensions: ['example.extension'] } },
    };

    const run = fakeRunner(configuration);

    for (const workspace of [first, second]) {
      await mkdir(join(workspace, '.devcontainer'));
      await writeFile(join(workspace, config), '{ /* existing configuration */ }');
      await containerCommand(provider, workspace, 'prepare', [], run);

      const files = await containerFiles(workspace);

      expect(JSON.parse(await readFile(files.config, 'utf8'))).toEqual({
        ...configuration,
        dockerComposeFile: [join(workspace, config, '..', 'compose.yml'), files.compose],
      });

      const overlay = JSON.parse(await readFile(files.compose, 'utf8'));

      for (const service of ['workspace', 'db']) {
        expect(overlay.services[service].labels['pi.workspace']).toBe(await realpath(workspace));
      }

      expect(await readFile(join(workspace, config), 'utf8')).toBe(
        '{ /* existing configuration */ }',
      );

      const up = run.mock.calls.find(
        ([command, args]) =>
          command === 'devcontainer' && args[0] === 'up' && args.includes(workspace),
      );

      expect(up?.[1]).toEqual(
        expect.arrayContaining([
          '--config',
          join(workspace, config),
          '--id-label',
          `pi.workspace=${await realpath(workspace)}`,
          'pi.devcontainer=true',
          '--override-config',
          files.config,
        ]),
      );
      expect(up?.[2]?.env).toEqual({ COMPOSE_PROJECT_NAME: files.project });
    }

    expect((await containerFiles(first)).project).not.toBe((await containerFiles(second)).project);
  },
);

it('exec maps relative cwd inside the configured workspace and preserves literal argv and exit code', async () => {
  const workspace = await fixture();
  const run = fakeRunner();
  const argv = ['node', '-e', 'console.log("$HOME; hello")', 'two words'];

  await containerCommand(provider, workspace, 'prepare', [], run);
  expect(await containerExec(provider, workspace, argv, 'packages/app', run)).toBe(23);
  expect(run.mock.calls.at(-1)?.[1].slice(-argv.length - 2)).toEqual([
    'exec',
    'packages/app',
    ...argv,
  ]);
  expect(run.mock.calls.at(-1)?.[2]?.stream).toBe(true);
  expect(
    run.mock.calls.some(
      ([, args]) => args[0] === 'ps' && args.includes('label=pi.devcontainer=true'),
    ),
  ).toBe(true);
  await containerCommand(provider, workspace, 'stop', [], run);
  await expect(containerExec(provider, workspace, argv, '.', run)).rejects.toThrow('not running');
});

it('preserves initialized state when cleanup fails so removal can be retried', async () => {
  const workspace = await fixture();
  const run = fakeRunner();

  await containerCommand(provider, workspace, 'prepare', [], run);

  const original = run.getMockImplementation();
  let failed = false;

  run.mockImplementation(async (command, args, options) => {
    if (!failed && command === 'docker' && args.some((arg) => arg === 'rm' || arg === 'down')) {
      failed = true;
      throw new Error('Docker unavailable');
    }

    return (original as ContainerRun)(command, args, options);
  });
  await expect(containerCommand(provider, workspace, 'remove', [], run)).rejects.toThrow(
    'Docker unavailable',
  );
  expect(
    JSON.parse(await readFile((await containerFiles(workspace)).state, 'utf8')).initialized,
  ).toBe(true);
  expect(await containerCommand(provider, workspace, 'remove', [], run)).toEqual({ removed: true });
});

it('logs malformed CLI output, shows its end and preserves data when setup fails', async () => {
  const workspace = await fixture();
  const base = fakeRunner();

  const run = mock<ContainerRun>(async (command, args, options) => {
    if (command === 'devcontainer' && args[0] === 'up') {
      return { stdout: 'not json, password=hunter2-secret', exitCode: 0 };
    }

    return base(command, args, options);
  });

  const failure = await containerCommand(provider, workspace, 'prepare', [], run).catch(
    (error: unknown) => (error instanceof Error ? error.message : ''),
  );

  const { log } = await containerFiles(workspace);

  expect(failure).toContain('Dev container setup failed.');
  expect(failure).toContain(`Full output: ${log}`);
  expect(failure).not.toContain('hunter2');
  expect(await readFile(log, 'utf8')).toContain('JSON');
  expect(run.mock.calls.at(-1)?.[1].at(-1)).toBe('stop');
  expect(run.mock.calls.some(([, args]) => args.includes('--volumes'))).toBe(false);
});

it('does not require a GitHub login for a public install', async () => {
  const workspace = await fixture();

  const home = await mkdtemp(join(tmpdir(), 'managed-home-'));

  directories.push(home);
  process.env['HOME'] = home;

  const base = fakeRunner();

  const run = mock<ContainerRun>(async (command, args, options) => {
    if (command === 'gh') throw new ManagedError('Not logged in');

    return base(command, args, options);
  });

  await expect(containerCommand(provider, workspace, 'prepare', [], run)).resolves.toEqual({
    prepared: true,
  });
  expect(run.mock.calls.find(([, args]) => args.includes('npm ci'))?.[2]?.input).toBe('\n\n');
  restoreEnv(originalEnv);
});

it('prepares non-Node repositories for agent exec without trying a package install', async () => {
  const workspace = await fixture();
  const run = fakeRunner();

  await rm(join(workspace, 'package.json'));
  await rm(join(workspace, 'package-lock.json'));

  expect(await containerCommand(provider, workspace, 'prepare', [], run)).toEqual({
    prepared: true,
  });
  expect(run.mock.calls.some(([command]) => command === 'gh')).toBe(false);
  expect(run.mock.calls.some(([, args]) => args.includes('npm install'))).toBe(false);
  expect(await containerExec(provider, workspace, ['python', '--version'], '.', run)).toBe(23);
  await expect(containerCommand(provider, workspace, 'start', ['astro-site'], run)).rejects.toThrow(
    'dev script',
  );
  expect(await containerExec(provider, workspace, ['python', '--version'], '.', run)).toBe(23);
});

it.each([false, true])(
  'routes dev containers with existing config=%s and removes only their routes',
  async (existing) => {
    const workspace = await fixture();
    const files = await containerFiles(workspace);
    const run = fakeRunner({ dockerComposeFile: 'compose.yml' });

    if (existing) {
      await writeFile(join(workspace, '.devcontainer.json'), '{"dockerComposeFile":"compose.yml"}');
    }

    process.env['XDG_CONFIG_HOME'] = join(workspace, 'config');

    try {
      await containerCommand(provider, workspace, 'prepare', [], run);

      const result = await containerCommand(
        provider,
        workspace,
        'start',
        ['astro-site'],
        run,
        'chat-feature',
      );

      expect(result).toMatchObject({
        container: { project: files.project },
        services: [
          {
            port: 49_152,
            origin: expect.stringMatching(/^http:\/\/chat-feature.astro-site\..*\.localhost$/),
          },
        ],
      });
      expect(await containerCommand(provider, workspace, 'status', [], run)).toEqual<unknown>({
        ...result,
        running: true,
      });
      expect(await containerCommand(provider, workspace, 'start', ['astro-site'], run)).toEqual(
        result,
      );

      const directory = join(workspace, 'config/visor/managed-proxy');
      const routes = (await readdir(directory)).filter((name) => name.endsWith('.yaml'));

      if (existing) {
        // The proxy joins the container's own network, not the other way round.
        expect(
          run.mock.calls.some(
            ([, args]) =>
              args.join(' ') ===
              `network connect --alias managed-proxy ${files.project}_default visor-managed-proxy`,
          ),
        ).toBe(true);
        expect(routes).toHaveLength(1);
        expect(await readFile(join(directory, routes[0] ?? ''), 'utf8')).toContain(
          'http://owned-container:3000',
        );
        expect(await readFile(join(workspace, '.devcontainer.json'), 'utf8')).toBe(
          '{"dockerComposeFile":"compose.yml"}',
        );
      } else {
        const compose = JSON.parse(await readFile(files.compose, 'utf8'));

        expect(
          run.mock.calls.filter(([, args]) => args.includes('--remove-existing-container')),
        ).toHaveLength(1);
        expect(compose.services.workspace.networks).toBeUndefined();
        expect(
          run.mock.calls.some(
            ([, args]) =>
              args.join(' ') ===
              `network connect --alias managed-proxy ${files.project}_default visor-managed-proxy`,
          ),
        ).toBe(true);
        expect(JSON.stringify(compose)).toContain('loadbalancer.server.port');
        expect(routes).toEqual([]);
      }

      await containerCommand(provider, workspace, 'stop', [], run);
      expect((await readdir(directory)).filter((name) => name.endsWith('.yaml'))).toEqual([]);
      await containerCommand(provider, workspace, 'start', ['astro-site'], run);
      await containerCommand(provider, workspace, 'remove', [], run);
      expect((await readdir(directory)).filter((name) => name.endsWith('.yaml'))).toEqual([]);
    } finally {
      restoreEnv(originalEnv);
    }
  },
);

it.each([
  [{ image: 'node' }, 'Only Compose-based'],
  [{ build: { dockerfile: 'Dockerfile' } }, 'Only Compose-based'],
  [
    { dockerComposeFile: 'compose.yml', initializeCommand: 'touch host-file' },
    'runs it on the host',
  ],
  [
    { dockerComposeFile: 'compose.yml', initializeCommand: ['sh', '-c', 'touch host-file'] },
    'runs it on the host',
  ],
  [
    { dockerComposeFile: 'compose.yml', initializeCommand: { setup: 'touch host-file' } },
    'runs it on the host',
  ],
])('refuses unsupported config %j before bringing anything up', async (configuration, message) => {
  const workspace = await fixture();
  const run = fakeRunner(configuration);

  await writeFile(join(workspace, '.devcontainer.json'), JSON.stringify(configuration));
  await expect(containerCommand(provider, workspace, 'prepare', [], run)).rejects.toThrow(message);
  expect(
    run.mock.calls.some(
      ([, args]) => args[0] === 'up' || args.includes('stop') || args.includes('--services'),
    ),
  ).toBe(false);
});

it('uses the declared package manager in generated container installs', async () => {
  const workspace = await fixture('bun.lock');
  const run = fakeRunner();

  await writeFile(
    join(workspace, 'package.json'),
    JSON.stringify({ packageManager: 'pnpm@10.0.0' }),
  );
  await containerCommand(provider, workspace, 'prepare', [], run);

  const files = await containerFiles(workspace);
  const config = JSON.parse(await readFile(files.config, 'utf8'));

  expect(config.postCreateCommand).toBe('corepack enable && pnpm install');
  await containerCommand(provider, workspace, 'start', ['astro-site'], run);

  const launch = run.mock.calls.find(
    ([command, args]) => command === 'devcontainer' && args.includes('launch'),
  );

  expect(launch?.[1]).toContain('pnpm');
  expect(launch?.[1]).not.toContain('bun');
});
