import { readFileSync, rmSync } from 'node:fs';

import { errorMessage } from '@visor/cli-shared/error-message';
import { readProcessOwner } from '@visor/cli-shared/process/process-owner';
import type { ProcessOwner } from '@visor/cli-shared/process/process-owner';
import type { ManagedEndpoint as Endpoint } from '@visor/shared/cli/managed-services';
import { isMissing } from '@visor/shared/fs-errors';
import { execa } from 'execa';

import { runContainer } from '../containers/run';
import type { ContainerRun } from '../containers/run';
import type { ManagedProvider } from '../provider';
import { savedMode } from '../workspaces/saved-mode';
import { status } from '../workspaces/services';
import {
  awaitRoutes,
  ensureProxy,
  parseRouteFile,
  routeFile,
  saveRouting,
  serviceOrigin,
  traefikProbe,
  writeRoutes,
} from './proxy';
import type { ProxyProbe, Routing } from './proxy';

type LentRoutes =
  | { state: 'unrouted' }
  | { state: 'elsewhere' }
  | { state: 'failed'; error: string }
  | { state: 'served'; endpoints: Endpoint[] };

type RouteOptions = {
  workspace: string;
  provider: Pick<ManagedProvider, 'hosts'>;
  ports: Record<string, number>;
  run?: ContainerRun;
  probe?: ProxyProbe;
  owner?: () => Promise<ProcessOwner>;
};

const worktreeRoot = async (directory: string) => {
  const result = await execa('git', ['rev-parse', '--show-toplevel'], {
    cwd: directory,
    reject: false,
  });

  return (result.exitCode === 0 && result.stdout.trim()) || undefined;
};

const ownedBy = (path: string, owner: ProcessOwner) => {
  try {
    const recorded = parseRouteFile(readFileSync(path, 'utf8')).owner;

    return recorded?.pid === owner.pid && recorded.started === owner.started;
  } catch (error) {
    if (isMissing(error)) return false;

    throw error;
  }
};

// oxlint-disable-next-line visor/comments -- signal handlers can't wait for a promise before the process exits
// Synchronous, so it can run from a signal handler, and it leaves a route another run has since taken.
const releaser = (routing: Routing, services: string[], owner: ProcessOwner) => () => {
  for (const service of services) {
    const path = routeFile(routing.key, service);

    if (ownedBy(path, owner)) rmSync(path, { force: true });
  }
};

const holdSignals = (release: () => void) => {
  // oxlint-disable-next-line visor/comments -- the terminal sends Ctrl-C to the whole foreground process group
  // The foreground command gets Ctrl-C too and ends the action, so this process only waits for it.
  const interrupt = () => {};

  const terminate = (signal: NodeJS.Signals) => {
    release();
    process.exit(signal === 'SIGHUP' ? 129 : 143);
  };

  process.on('SIGINT', interrupt);
  process.once('SIGTERM', terminate);
  process.once('SIGHUP', terminate);

  return () => {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
    process.off('SIGHUP', terminate);
  };
};

const unmanagedPorts = async (workspace: string, ports: Record<string, number>) => {
  const managed = new Set((await status(workspace)).services.map(({ service }) => service));

  return Object.entries(ports).filter(([service]) => !managed.has(service));
};

export const withRoutes = async <T>(
  {
    workspace,
    provider,
    ports,
    run = runContainer,
    probe = traefikProbe,
    owner = () => readProcessOwner(process.pid),
  }: RouteOptions,
  action: (routes: LentRoutes) => Promise<T>,
): Promise<T> => {
  const root = await worktreeRoot(workspace);

  if (!root || !Object.keys(ports).length) return action({ state: 'unrouted' });

  if ((await savedMode(root)) === 'container') return action({ state: 'elsewhere' });

  const unmanaged = await unmanagedPorts(root, ports);

  if (!unmanaged.length) return action({ state: 'elsewhere' });

  const routing = await saveRouting(root);

  const endpoints = unmanaged.map(([service, port]) => ({
    service,
    port,
    origin: serviceOrigin(provider, routing, service, port),
  }));

  const self = await owner();

  const release = releaser(
    routing,
    endpoints.map(({ service }) => service),
    self,
  );

  let served: Endpoint[];

  try {
    await ensureProxy(run);

    const desired = await writeRoutes(routing, endpoints, { owner: self });

    served = endpoints.filter(({ origin }) => desired.hostnames.includes(new URL(origin).hostname));
    await awaitRoutes(desired, run, probe);
  } catch (error) {
    release();

    return action({ state: 'failed', error: errorMessage(error) });
  }

  if (!served.length) return action({ state: 'elsewhere' });

  const releaseSignals = holdSignals(release);

  try {
    return await action({ state: 'served', endpoints: served });
  } finally {
    releaseSignals();
    release();
  }
};
