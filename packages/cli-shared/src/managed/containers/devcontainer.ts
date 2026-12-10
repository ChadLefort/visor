import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { writeJsonFile } from '@visor/cli-shared/json-file';
import { listeningScript, READY_TIMEOUT_MS } from '@visor/cli-shared/managed/ports';
import { MAX_PORT } from '@visor/shared/network';
import { z } from 'zod';

import { exists, hasPackages } from '../files';
import { ASTRO_DEV_ENV } from '../generic-provider';
import { containerPackageCommands, planServices } from '../plan';
import { ManagedError, WORKSPACE_LABEL } from '../provider';
import type { ManagedProvider } from '../provider';
import {
  awaitRoutes,
  ensureProxy,
  joinProxy,
  leaveProxy,
  removeRoutes,
  routeCompose,
  serviceOrigin,
  writeRoutes,
} from '../proxy/proxy';
import type { ProxyProbe, Routing } from '../proxy/proxy';
import { workspaceFilesIn } from '../workspace-files';
import { runContainerExec } from './exec';
import { assertProjectOwner, lifecycleCommand, ownCompose } from './project';
import { ContainerFailure, installCredentials, redact, withCredentials } from './run';
import type { ContainerRun } from './run';

type Files = {
  workspace: string;
  project: string;
  compose: string;
  state: string;
  config: string;
};

const stateSchema = z.object({
  initialized: z.boolean(),
  services: z.array(z.object({ service: z.string(), port: z.number(), origin: z.string() })),
  config: z.string(),
  composeFiles: z.array(z.string()).default([]),
  containerId: z.string().optional(),
  port: z.number().optional(),
});

export const DEVCONTAINER_CONFIGS = ['.devcontainer/devcontainer.json', '.devcontainer.json'];

const DEVCONTAINER_LABEL = 'pi.devcontainer=true';

const APP_PORT = 3000;

const argumentsFor = (workspace: string, files: Files, config: string) => [
  '--workspace-folder',
  workspace,
  '--config',
  config,
  '--id-label',
  `${WORKSPACE_LABEL}=${files.workspace}`,
  '--id-label',
  DEVCONTAINER_LABEL,
  ...(config === files.config ? [] : ['--override-config', files.config]),
  '--mount-workspace-git-root',
  'false',
];

const workspaceContainers = async (files: Files, run: ContainerRun) => {
  const result = await run('docker', [
    'ps',
    '--quiet',
    '--filter',
    `label=${WORKSPACE_LABEL}=${files.workspace}`,
    '--filter',
    `label=${DEVCONTAINER_LABEL}`,
  ]);

  return result.stdout.trim().split('\n').filter(Boolean);
};

const inContainer = (
  workspace: string,
  files: Files,
  config: string,
  argv: string[],
  run: ContainerRun,
) =>
  run('devcontainer', ['exec', ...argumentsFor(workspace, files, config), ...argv], {
    cwd: workspace,
    env: { COMPOSE_PROJECT_NAME: files.project },
  });

type State = z.infer<typeof stateSchema>;

type PackageCommands = Awaited<ReturnType<typeof containerPackageCommands>>;

type DevcontainerContext = {
  workspace: string;
  files: Files;
  state: State;
  run: ContainerRun;
  routing?: Routing;
  provider: ManagedProvider;
  probe: ProxyProbe;
};

const readState = async (files: Files) => {
  const saved = await exists(files.state);

  const state: State = saved
    ? stateSchema.parse(JSON.parse(await readFile(files.state, 'utf8')))
    : { initialized: false, services: [], config: files.config, composeFiles: [] };

  return { saved, state };
};

const saveState = (files: Files, state: State) =>
  writeJsonFile(files.state, { ...state, project: files.project });

const cleanupCompose = async (
  { workspace, files, state, run }: DevcontainerContext,
  remove: boolean,
) => {
  if (remove) await leaveProxy(files.project, run);

  await run(
    'docker',
    [
      'compose',
      '--project-name',
      files.project,
      ...state.composeFiles.flatMap((file) => ['--file', file]),
      ...(remove ? ['down', '--volumes', '--remove-orphans'] : ['stop']),
    ],
    { cwd: workspace },
  );
};

const cleanup = async (context: DevcontainerContext, remove: boolean) => {
  const { files, state } = context;

  await removeRoutes(context.workspace);

  if (state.composeFiles.length) await cleanupCompose(context, remove);

  state.services = [];

  if (remove) {
    state.initialized = false;
    delete state.containerId;
  }

  saveState(files, state);
};

const ready = async ({ workspace, files, state, run }: DevcontainerContext) => {
  if (
    state.port === undefined ||
    !state.services.length ||
    !(await workspaceContainers(files, run)).length
  ) {
    return false;
  }

  return inContainer(
    workspace,
    files,
    state.config,
    ['node', '-e', listeningScript([state.port])],
    run,
  ).then(
    () => true,
    () => false,
  );
};

const writeGenericCompose = async (
  { workspace, files, provider, routing }: DevcontainerContext,
  services: string[] = [],
) => {
  const document = JSON.stringify(
    routeCompose(
      {
        services: {
          workspace: {
            image:
              'mcr.microsoft.com/devcontainers/typescript-node:24-bookworm@sha256:973037be1c64ff7f0b9409ae136fd7fe83718b2af30e8872ba11ac69a422eb9b',
            labels: { [WORKSPACE_LABEL]: files.workspace },
            working_dir: '/workspace',
            command: ['sleep', 'infinity'],
            // pnpm's store beside node_modules, in its volume, rather than as .pnpm-store in the worktree.
            environment: {
              npm_config_store_dir: '/workspace/node_modules/.pnpm-store',
              pnpm_config_store_dir: '/workspace/node_modules/.pnpm-store',
            },
            volumes: [
              { type: 'bind', source: workspace, target: '/workspace' },
              'node_modules:/workspace/node_modules',
              'npm_cache:/root/.npm',
              'cache:/root/.cache',
              'bun:/root/.bun',
            ],
            ports: [`127.0.0.1::${APP_PORT}`],
          },
        },
        volumes: { node_modules: {}, npm_cache: {}, cache: {}, bun: {} },
      },
      provider,
      routing,
      Object.fromEntries(services.map((service) => [service, APP_PORT])),
    ),
  );

  const changed = (await readFile(files.compose, 'utf8').catch(() => '')) !== document;

  await writeFile(files.compose, document, { mode: 0o600 });

  return changed;
};

const writeGenericConfig = async (
  context: DevcontainerContext,
  commands: PackageCommands | undefined,
) => {
  const { files, state } = context;

  await writeGenericCompose({ ...context, routing: undefined });
  await writeFile(
    files.config,
    JSON.stringify({
      dockerComposeFile: files.compose,
      service: 'workspace',
      workspaceFolder: '/workspace',
      remoteUser: 'root',
      ...(commands ? { postCreateCommand: commands.install } : {}),
    }),
    { mode: 0o600 },
  );
  state.composeFiles = [files.compose];
};

export const assertNeverHosted = async (workspace: string, stateFile: string) => {
  if (await exists(workspaceFilesIn(dirname(stateFile)).state)) {
    throw new ManagedError(
      `${workspace} already ran on the host. Remove that worktree (or use another branch), then prepare it in container mode again.`,
    );
  }

  if (await hasPackages(workspace)) {
    throw new ManagedError(
      `${workspace} has host node_modules from a host-mode run. Remove that worktree (or use another branch), then prepare it in container mode again.`,
    );
  }
};

const initializeConfig = async (
  context: DevcontainerContext,
  commands: PackageCommands | undefined,
) => {
  const { workspace, files, state } = context;

  await assertNeverHosted(workspace, files.state);

  for (const candidate of DEVCONTAINER_CONFIGS) {
    if (await exists(join(workspace, candidate))) {
      state.config = join(workspace, candidate);
      break;
    }
  }

  if (state.config === files.config) await writeGenericConfig(context, commands);

  saveState(files, state);
};

const readOwnerConfiguration = async ({ workspace, files, state, run }: DevcontainerContext) => {
  const args = argumentsFor(workspace, files, state.config);

  args.splice(args.indexOf('--override-config'), 2);

  const options = { cwd: workspace, env: { COMPOSE_PROJECT_NAME: files.project } };
  const response = await run('devcontainer', ['read-configuration', ...args], options);

  const { configuration } = z
    .object({
      configuration: z.looseObject({
        initializeCommand: z
          .union([z.string(), z.array(z.string()), z.record(z.string(), z.unknown())])
          .optional(),
        dockerComposeFile: z.union([z.string(), z.array(z.string())]).optional(),
      }),
    })
    .parse(JSON.parse(response.stdout));

  const initialize = configuration.initializeCommand;

  if (initialize && Object.keys(initialize).length) {
    throw new ManagedError(
      'initializeCommand is not supported: the Dev Containers CLI runs it on the host even with --skip-post-create.',
    );
  }

  const compose = configuration.dockerComposeFile;

  if (!compose || (Array.isArray(compose) && !compose.length)) {
    throw new ManagedError(
      'Only Compose-based dev containers are supported; dockerComposeFile is required.',
    );
  }

  const composeFiles = (Array.isArray(compose) ? compose : [compose]).map((file: string) =>
    resolve(dirname(state.config), file),
  );

  return { configuration, composeFiles };
};

const readContainerConfiguration = async (context: DevcontainerContext) => {
  const { workspace, files, state, run } = context;

  if (state.config === files.config) return;

  const { configuration, composeFiles } = await readOwnerConfiguration(context);

  const { stdout } = await run(
    'docker',
    [
      'compose',
      '--project-name',
      files.project,
      ...composeFiles.flatMap((file: string) => ['--file', file]),
      'config',
      '--services',
    ],
    { cwd: workspace, env: { COMPOSE_PROJECT_NAME: files.project } },
  );

  const services = Object.fromEntries(
    stdout
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((name) => [name, {}]),
  );

  await writeFile(files.compose, JSON.stringify(ownCompose({ services }, files.workspace)), {
    mode: 0o600,
  });
  state.composeFiles = [...composeFiles, files.compose];
  await writeFile(
    files.config,
    JSON.stringify({ ...configuration, dockerComposeFile: state.composeFiles }),
    {
      mode: 0o600,
    },
  );
  saveState(files, state);
};

const DevcontainerUpSchema = z.object({
  outcome: z.literal('success'),
  containerId: z.string().min(1),
});

const bringContainerUp = async (
  context: DevcontainerContext,
  recreate = false,
  preparing = false,
) => {
  const { workspace, files, state, run } = context;

  const args = argumentsFor(workspace, files, state.config);
  const options = { cwd: workspace, env: { COMPOSE_PROJECT_NAME: files.project } };

  // Lifecycle hooks may prompt for owner credentials; installation is a separate, scoped command.
  const result: unknown = JSON.parse(
    (
      await run(
        'devcontainer',
        [
          'up',
          ...args,
          '--skip-post-create',
          '--no-lockfile',
          ...(recreate ? ['--remove-existing-container'] : []),
        ],
        options,
      )
    ).stdout,
  );

  const started = DevcontainerUpSchema.safeParse(result);

  if (!started.success) {
    throw new ContainerFailure('Dev container startup failed.', redact(JSON.stringify(result)));
  }

  state.containerId = started.data.containerId;
  saveState(files, state);

  if (context.routing) await joinProxy(files.project, run, preparing);

  return started.data.containerId;
};

const installDependencies = async (
  { workspace, files, state, run }: DevcontainerContext,
  commands: PackageCommands | undefined,
) => {
  if (state.initialized) return;

  if (commands) {
    await runContainerExec(
      run,
      'devcontainer',
      ['exec', ...argumentsFor(workspace, files, state.config)],
      withCredentials(['sh', '-ec', commands.install]),
      {
        cwd: workspace,
        env: { COMPOSE_PROJECT_NAME: files.project },
        input: await installCredentials(run, workspace),
      },
    );
  }

  state.initialized = true;
  saveState(files, state);
};

const discoverPublishedPort = async (
  { files, state, run, provider, routing }: DevcontainerContext,
  containerId: string,
  services: string[],
) => {
  const published = (await run('docker', ['port', containerId])).stdout;

  const ports = [...published.matchAll(/^(\d+)\/tcp -> (127\.0\.0\.1|0\.0\.0\.0):(\d+)$/gm)].filter(
    (match) =>
      Number(match[1]) > 0 &&
      Number(match[1]) <= MAX_PORT &&
      Number(match[3]) > 0 &&
      Number(match[3]) <= MAX_PORT,
  );

  const port = ports.find((match) => match[1] === String(APP_PORT)) ?? ports[0];

  if (!port) {
    throw new ManagedError(
      'The dev container must publish an application TCP port to the host. forwardPorts alone does not publish Docker ports.',
    );
  }

  state.port = Number(port[1]);
  state.services = services.map((service) => ({
    service,
    port: Number(port[3]),
    origin: serviceOrigin(provider, routing, service, Number(port[3])),
  }));
  saveState(files, state);

  return state.port;
};

const launchDevServer = async (
  { workspace, files, state, run }: DevcontainerContext,
  commands: PackageCommands,
) => {
  await inContainer(
    workspace,
    files,
    state.config,
    [
      'sh',
      '-c',
      'nohup "$@" > /tmp/managed-dev.log 2>&1 < /dev/null &',
      'launch',
      'env',
      `PORT=${state.port}`,
      'HOST=0.0.0.0',
      ...Object.entries(ASTRO_DEV_ENV).map(([name, value]) => `${name}=${value}`),
      ...commands.dev,
      '--host',
      '0.0.0.0',
      '--port',
      String(state.port),
    ],
    run,
  );
};

const waitForDevServer = async (
  { workspace, files, state, run }: DevcontainerContext,
  port: number,
) => {
  await inContainer(
    workspace,
    files,
    state.config,
    ['node', '-e', listeningScript([port], READY_TIMEOUT_MS)],
    run,
  );
};

const routeExistingContainer = async ({
  files,
  state,
  run,
  routing,
  probe,
}: DevcontainerContext) => {
  if (!routing || state.config === files.config || !state.services.length) return;

  if (!state.containerId || state.port === undefined) {
    throw new ManagedError('Missing dev container endpoint.');
  }

  const { stdout } = await run('docker', ['inspect', '--format', '{{.Name}}', state.containerId]);

  const desired = await writeRoutes(routing, state.services, {
    target: stdout.trim().replace(/^\//, ''),
    port: state.port,
  });

  await awaitRoutes(desired, run, probe);
};

const setUpContainer = async (
  context: DevcontainerContext,
  command: 'prepare' | 'start',
  services: string[],
  commands: PackageCommands | undefined,
) => {
  try {
    const changed =
      command === 'start' && context.state.config === context.files.config
        ? await writeGenericCompose(context, services)
        : false;

    const containerId = await bringContainerUp(
      context,
      changed && Boolean(context.state.containerId),
      command === 'prepare',
    );

    await installDependencies(context, commands);

    if (command === 'prepare') return { prepared: true };

    if (!services.length || !commands) {
      return { services: [], container: { project: context.files.project } };
    }

    const port = await discoverPublishedPort(context, containerId, services);

    await launchDevServer(context, commands);
    await waitForDevServer(context, port);
    await routeExistingContainer(context);

    return { services: context.state.services, container: { project: context.files.project } };
  } catch (error) {
    await cleanup(context, false);

    if (error instanceof ManagedError) throw error;

    throw new ContainerFailure('Dev container setup failed.', redact(String(error)));
  }
};

const runningServices = async (context: DevcontainerContext, services: string[]) => {
  const { state, routing, provider } = context;

  if (
    services.length === state.services.length &&
    services.every((id) =>
      state.services.some(
        ({ service, port, origin }) =>
          service === id && origin === serviceOrigin(provider, routing, id, port),
      ),
    ) &&
    (await ready(context))
  ) {
    await routeExistingContainer(context);

    return { services: state.services, container: { project: context.files.project } };
  }

  throw new ManagedError(
    'Stop this container workspace before changing services or restarting failed servers. Stop preserves its data.',
  );
};

const prepareOrStart = async (
  context: DevcontainerContext,
  provider: ManagedProvider,
  command: 'prepare' | 'start',
  requested: string[],
  saved: boolean,
) => {
  const { workspace, state } = context;
  const services = planServices(provider, requested);

  const commands = (await exists(join(workspace, 'package.json')))
    ? containerPackageCommands(workspace)
    : undefined;

  if (command === 'start' && services.length && !commands) {
    throw new ManagedError(
      "The generic provider's service startup requires a package.json dev script. Use managed exec for this repository's commands.",
    );
  }

  if (!saved) await initializeConfig(context, commands);

  await assertProjectOwner(context.files.project, context.files.workspace, context.run);
  await readContainerConfiguration(context);

  if (command === 'start' && context.routing) await ensureProxy(context.run);

  if (command === 'start' && state.services.length) return runningServices(context, services);

  if (command === 'prepare' && state.services.length && (await ready(context))) {
    return { prepared: true };
  }

  return setUpContainer(context, command, services, commands);
};

export const devcontainerCommand = async (
  provider: ManagedProvider,
  workspace: string,
  files: Files,
  command: 'prepare' | 'start' | 'status' | 'stop' | 'remove',
  requested: string[],
  run: ContainerRun,
  routing: Routing | undefined,
  probe: ProxyProbe,
) => {
  const { saved, state } = await readState(files);
  const context = { workspace, files, state, run, routing, provider, probe };

  if (command === 'prepare' || command === 'start') {
    return prepareOrStart(context, provider, command, requested, saved);
  }

  return lifecycleCommand(command, {
    files,
    run,
    services: state.services,
    cleanup: (remove) => cleanup(context, remove),
    ready: () => ready(context),
  });
};

export const devcontainerExec = async (
  workspace: string,
  files: Files,
  argv: string[],
  cwd: string,
  run: ContainerRun,
) => {
  const state = stateSchema.parse(JSON.parse(await readFile(files.state, 'utf8')));

  if (!(await workspaceContainers(files, run)).length) {
    throw new ManagedError('Workspace container is not running. Start it first.');
  }

  return (
    await runContainerExec(
      run,
      'devcontainer',
      ['exec', ...argumentsFor(workspace, files, state.config)],
      ['sh', '-c', 'cd -- "./$1" && shift && exec "$@"', 'exec', cwd, ...argv],
      { cwd: workspace, env: { COMPOSE_PROJECT_NAME: files.project }, stream: true },
    )
  ).exitCode;
};
