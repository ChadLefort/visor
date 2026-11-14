import { createHash } from 'node:crypto';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';

import type { ManagedEndpoint as Endpoint } from '@visor/shared/managed-protocol';
import { MAX_PORT, MIN_MANAGED_PORT } from '@visor/shared/network';
import { singleQuote } from '@visor/shared/shell-quote';
import { execa } from 'execa';
import lockfile from 'proper-lockfile';
import { z } from 'zod';

import { writeJsonFile } from '../../utils/json-file';
import { listeningScript } from '../../utils/ports';
import { exists, hasPackages } from '../files';
import { gitDir } from '../git-dir';
import { planServices } from '../plan';
import { type ContainerPlan, hostRequired, ManagedError, type ManagedProvider } from '../provider';
import {
  ensureProxy,
  joinProxy,
  leaveProxy,
  readRouting,
  removeRoutes,
  routeCompose,
  type Routing,
  saveRouting,
  serviceOrigin,
} from '../proxy/proxy';
import { devcontainerCommand, devcontainerExec } from './devcontainer';
import { runContainerExec } from './exec';
import { assertProjectOwner, lifecycleCommand, lockProject, ownCompose } from './project';
import {
  ContainerFailure,
  type ContainerRun,
  installCredentials,
  runContainer,
  withCredentials,
} from './run';

const stateSchema = z.object({
  initialized: z.boolean(),
  services: z.array(z.object({ service: z.string(), port: z.number().int(), origin: z.string() })),
});

// Each worktree is its own Compose project, since one project's `down` removes all its containers.
// The shared prefix lists them together in Docker Desktop instead.
const projectName = async (workspace: string) => {
  const host = (await readRouting(workspace))?.host;

  return `visor-devcontainer-${host ?? createHash('sha256').update(workspace).digest('hex').slice(0, 20)}`;
};

export const containerFiles = async (workspace: string) => {
  // First, so a folder that's gone or isn't a worktree is refused by name.
  const directory = await gitDir(workspace);
  const canonical = await realpath(workspace);

  const state = join(directory, 'managed-container.json');

  const saved: unknown = await readFile(state, 'utf8').then(
    (text) => z.object({ project: z.unknown().optional() }).parse(JSON.parse(text)).project,
    () => undefined,
  );

  const project = typeof saved === 'string' ? saved : await projectName(canonical);

  return {
    workspace: canonical,
    project,
    compose: join(directory, 'managed-compose.json'),
    state,
    config: join(directory, 'devcontainer.json'),
    log: join(directory, 'managed-container.log'),
  };
};

const TAIL_LINES = 40;

const reported = async (log: string, error: unknown) => {
  if (!(error instanceof ContainerFailure)) return error;

  // Without the log, the tail below is all there is, and the message doesn't point at a missing file.
  const saved = await writeFile(log, error.output, { mode: 0o600 }).then(
    () => true,
    () => false,
  );

  const tail = error.output.trim().split('\n').slice(-TAIL_LINES).join('\n').slice(-4000);

  return new ManagedError(
    [error.message, tail && `Last output:\n${tail}`, saved && `Full output: ${log}`]
      .filter(Boolean)
      .join('\n'),
  );
};

type Files = Awaited<ReturnType<typeof containerFiles>>;

// Stacks from before the rename were `pi-` projects. Compose finds a stack's containers and volumes
// by project, so one keeps its name while it has any, and takes the new name once it's gone.
const currentProject = async (files: Files, run: ContainerRun) => {
  if (!files.project.startsWith('pi-')) return files.project;

  const label = `label=com.docker.compose.project=${files.project}`;

  for (const args of [
    ['ps', '--all', '--quiet', '--filter', label],
    ['volume', 'ls', '--quiet', '--filter', label],
  ])
    if ((await run('docker', args)).stdout.trim()) return files.project;

  const project = await projectName(files.workspace);
  const saved: unknown = JSON.parse(await readFile(files.state, 'utf8'));

  if (!writeJsonFile(files.state, { ...z.looseObject({}).parse(saved), project }))
    throw new ManagedError('Could not save container workspace state.');

  return project;
};

export const isContainer = async (workspace: string) =>
  exists((await containerFiles(workspace)).state);

type Context = {
  provider: ManagedProvider;
  workspace: string;
  files: Files;
  plan: ContainerPlan;
  state: z.infer<typeof stateSchema>;
  routing?: Routing;
  run: ContainerRun;
};

const compose = async ({ files, run }: Context, ...args: string[]) =>
  (
    await run('docker', [
      'compose',
      '--project-name',
      files.project,
      '--file',
      files.compose,
      ...args,
    ])
  ).stdout;

const save = ({ files, state }: Context) => {
  if (!writeJsonFile(files.state, { ...state, project: files.project }))
    throw new ManagedError('Could not save container workspace state.');
};

const cleanup = async (context: Context, remove = false) => {
  await removeRoutes(context.workspace);

  if (remove) await leaveProxy(context.files.project, context.run);

  await compose(context, ...(remove ? ['down', '--volumes', '--remove-orphans'] : ['stop']));

  if (remove) context.state.initialized = false;

  context.state.services = [];
  save(context);
};

const ready = async (context: Context) => {
  const { state, plan } = context;

  if (!state.initialized || !state.services.length) return false;

  const ports = state.services.map(({ service }) => plan.ports[service]);

  return compose(context, 'exec', '-T', 'workspace', 'node', '-e', listeningScript(ports)).then(
    () => true,
    () => false,
  );
};

const restore = async (
  context: Context,
  { service, command, input, source }: NonNullable<ContainerPlan['restore']>,
) => {
  const { files, run } = context;

  await run(
    'docker',
    [
      'compose',
      '--project-name',
      files.project,
      '--file',
      files.compose,
      'exec',
      '-T',
      service,
      ...command,
    ],
    {
      input,
    },
  ).catch(() => {
    throw new ManagedError(
      `Couldn't copy ${source} into the container. Make sure it's running, then prepare again.`,
    );
  });
};

const configureCompose = async (context: Context, services: string[]) => {
  const { files, workspace, plan, routing, provider, run } = context;

  if (!(await exists(files.state))) {
    if (await exists(join(dirname(files.state), 'managed.json')))
      throw new ManagedError(
        `${workspace} already ran on the host. Remove that worktree (or use another branch), then prepare it in container mode again.`,
      );

    if (await hasPackages(workspace))
      throw new ManagedError(
        `${workspace} has host node_modules from a host-mode run. Remove that worktree (or use another branch), then prepare it in container mode again.`,
      );
  }

  const ports = Object.fromEntries(
    services.map((service) => {
      const port = plan.ports[service];

      if (port === undefined) throw new ManagedError(`No container port for ${service}.`);

      return [service, port];
    }),
  );

  await assertProjectOwner(files.project, files.workspace, run);

  const document = ownCompose(
    routeCompose(plan.compose, provider, routing, ports),
    files.workspace,
  );

  await writeFile(files.compose, JSON.stringify(document), { mode: 0o600 });
  save(context);
};

const initialize = async (context: Context, services: string[]) => {
  const { files, plan, state, routing, run } = context;

  await configureCompose(context, services);

  try {
    await compose(context, 'up', '-d', '--wait', '--wait-timeout', '180');

    if (routing) await joinProxy(files.project, run);

    if (!state.initialized) {
      if (plan.install) {
        await runContainerExec(
          run,
          'docker',
          [
            'compose',
            '--project-name',
            files.project,
            '--file',
            files.compose,
            'exec',
            '-T',
            'workspace',
          ],
          withCredentials(plan.install),
          { input: await installCredentials(run, files.workspace) },
        );
      }

      if (plan.restore) await restore(context, plan.restore);

      await compose(context, 'exec', '-T', 'workspace', ...plan.initialize);
      state.initialized = true;
      save(context);
    }

    if (plan.refresh) await compose(context, 'exec', '-T', 'workspace', ...plan.refresh);
  } catch (error) {
    await cleanup(context);
    throw error;
  }
};

const publishedEndpoints = async (context: Context, services: string[]) => {
  const { plan, provider, routing } = context;
  const endpoints: Endpoint[] = [];

  for (const service of services) {
    const address = (
      await compose(context, 'port', 'workspace', String(plan.ports[service]))
    ).trim();

    const port = Number(address.match(/^127\.0\.0\.1:(\d+)$/)?.[1]);

    if (!Number.isInteger(port) || port < MIN_MANAGED_PORT || port > MAX_PORT)
      throw new ManagedError('Docker returned an invalid loopback port.');

    endpoints.push({
      service,
      port,
      origin: serviceOrigin(provider, routing, service, port),
    });
  }

  return endpoints;
};

const launchServices = async (context: Context, services: string[]) => {
  const { plan, state } = context;

  try {
    const endpoints = await publishedEndpoints(context, services);

    for (const launch of await plan.launches(endpoints)) {
      const environment = Object.entries(launch.env ?? {}).flatMap(([key, value]) => [
        '-e',
        `${key}=${value}`,
      ]);

      const script = `exec ${[launch.command, ...launch.args].map(singleQuote).join(' ')} > /tmp/managed-${launch.service}.log 2>&1`;

      await compose(
        context,
        'exec',
        '-T',
        '-d',
        ...environment,
        '-w',
        launch.cwd ?? '/workspace',
        'workspace',
        'sh',
        '-c',
        script,
      );
    }

    state.services = endpoints;
    save(context);

    const ports = services.map((service) => plan.ports[service]);

    await compose(
      context,
      'exec',
      '-T',
      'workspace',
      'node',
      '-e',
      listeningScript(ports, 180_000),
    );

    return {
      services: endpoints,
      container: { project: context.files.project },
      ...(plan.notes?.length ? { notes: plan.notes } : {}),
    };
  } catch (error) {
    await cleanup(context);
    throw error;
  }
};

const prepareOrStart = async (
  context: Context,
  command: 'prepare' | 'start',
  requested: string[],
) => {
  const { state, files, provider, routing } = context;
  const container = { project: files.project };
  const services = planServices(provider, requested);

  if (command === 'start') await assertProjectOwner(files.project, files.workspace, context.run);

  if (command === 'start' && routing) await ensureProxy(context.run);

  if (command === 'start' && state.services.length) {
    if (
      services.length === state.services.length &&
      services.every((id) =>
        state.services.some(
          (item) =>
            item.service === id && item.origin === serviceOrigin(provider, routing, id, item.port),
        ),
      ) &&
      (await ready(context))
    )
      return { services: state.services, container };

    throw new ManagedError(
      'Stop this container workspace before changing services, host or restarting failed servers. Stop preserves its data.',
    );
  }

  if (command === 'prepare' && state.services.length) {
    await assertProjectOwner(files.project, files.workspace, context.run);

    if (await ready(context)) return { prepared: true };
  }

  // Prepare can initialize infrastructure before the shared proxy network exists.
  if (command === 'prepare') context.routing = undefined;

  await initialize(context, services);

  if (command === 'prepare') return { prepared: true };

  return launchServices(context, services);
};

const runCommand = async (
  context: Context,
  command: 'prepare' | 'start' | 'status' | 'stop' | 'remove',
  requested: string[],
) => {
  if (command === 'prepare' || command === 'start')
    return prepareOrStart(context, command, requested);

  return lifecycleCommand(command, {
    files: context.files,
    run: context.run,
    services: context.state.services,
    cleanup: (remove) => cleanup(context, remove),
    ready: () => ready(context),
  });
};

const commandRouting = async (
  provider: ManagedProvider,
  workspace: string,
  command: 'prepare' | 'start' | 'status' | 'stop' | 'remove',
  host?: string,
) => {
  const routing =
    command === 'start' ? await saveRouting(workspace, host) : await readRouting(workspace);

  if (provider.hosts && (command === 'prepare' || command === 'start') && !routing)
    throw hostRequired(provider);

  return routing;
};

const lockedCommand = async (
  provider: ManagedProvider,
  workspace: string,
  command: 'prepare' | 'start' | 'status' | 'stop' | 'remove',
  requested: string[] = [],
  run: ContainerRun = runContainer,
  host?: string,
) => {
  if (!provider.container)
    throw new ManagedError(`${provider.name} does not support container workspaces.`);

  const files = await containerFiles(workspace);

  const release = await lockfile.lock(files.state, {
    realpath: false,
    stale: 30_000,
    update: 10_000,
  });

  let releaseProject: (() => Promise<void>) | undefined;

  try {
    const routing = await commandRouting(provider, workspace, command, host);

    files.project = await currentProject(files, run);

    releaseProject = await lockProject(files.project);

    if (provider.container === 'devcontainer')
      return await devcontainerCommand(
        provider,
        workspace,
        files,
        command,
        requested,
        run,
        routing,
      );

    const state = (await exists(files.state))
      ? stateSchema.parse(JSON.parse(await readFile(files.state, 'utf8')))
      : { initialized: false, services: [] as Endpoint[] };

    return await runCommand(
      {
        provider,
        workspace,
        files,
        plan: provider.container(workspace, command === 'start' ? routing?.host : undefined),
        state,
        run,
        routing,
      },
      command,
      requested,
    );
  } finally {
    await releaseProject?.();
    await release();
  }
};

export const containerCommand = async (...args: Parameters<typeof lockedCommand>) => {
  try {
    return await lockedCommand(...args);
  } catch (error) {
    throw await reported((await containerFiles(args[1])).log, error);
  }
};

const hostExec = async (workspace: string, [command = '', ...args]: string[], cwd: string) =>
  (await execa(command, args, { cwd: join(workspace, cwd), stdio: 'inherit', reject: false }))
    .exitCode ?? 1;

export const containerExec = async (
  provider: ManagedProvider,
  workspace: string,
  argv: string[],
  cwd = '.',
  run: ContainerRun = runContainer,
) => {
  if (!(await isContainer(workspace))) return hostExec(workspace, argv, cwd);

  const files = await containerFiles(workspace);
  const release = await lockProject(files.project);

  try {
    await assertProjectOwner(files.project, files.workspace, run);

    if (provider.container === 'devcontainer')
      return await devcontainerExec(workspace, files, argv, cwd, run);

    const base = ['compose', '--project-name', files.project, '--file', files.compose];

    const { stdout } = await run('docker', [
      ...base,
      'ps',
      '--status',
      'running',
      '--quiet',
      'workspace',
    ]);

    if (!stdout.trim())
      throw new ManagedError('Workspace container is not running. Start it first.');

    return (
      await runContainerExec(
        run,
        'docker',
        [...base, 'exec', '-T', '-w', posix.join('/workspace', cwd), 'workspace'],
        argv,
        { stream: true },
      )
    ).exitCode;
  } catch (error) {
    throw await reported(files.log, error);
  } finally {
    await release();
  }
};
