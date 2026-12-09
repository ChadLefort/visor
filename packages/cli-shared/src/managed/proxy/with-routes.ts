import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

import { errorMessage } from '@visor/cli-shared/error-message';
import type { ManagedEndpoint as Endpoint } from '@visor/shared/cli/managed-services';
import { isMissing } from '@visor/shared/fs-errors';

import { isContainer } from '../containers/container';
import { runContainer } from '../containers/run';
import type { ContainerRun } from '../containers/run';
import { findGitDir } from '../git-dir';
import type { ManagedProvider } from '../provider';
import { status } from '../workspaces/services';
import {
  awaitRoutes,
  ensureProxy,
  readRouting,
  routeFile,
  serviceOrigin,
  traefikProbe,
  writeRoutes,
} from './proxy';
import type { ProxyProbe } from './proxy';

type LentRoutes =
  | { state: 'unrouted' }
  | { state: 'managed' }
  | { state: 'failed'; error: string }
  | { state: 'served'; endpoints: Endpoint[] };

type RouteOptions = {
  workspace: string;
  provider: Pick<ManagedProvider, 'hosts'>;
  ports: Record<string, number>;
  run?: ContainerRun;
  probe?: ProxyProbe;
};

const readContents = async (path: string): Promise<string | undefined> => {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (!isMissing(error)) throw error;

    return undefined;
  }
};

const restorer = (path: string, previous: string | undefined, written: string) => () => {
  let current: string | undefined;

  try {
    current = readFileSync(path, 'utf8');
  } catch (error) {
    if (!isMissing(error)) throw error;
  }

  if (current !== written) return;

  if (previous === undefined) rmSync(path, { force: true });
  else writeFileSync(path, previous);
};

const holdSignals = (restore: () => void) => {
  // oxlint-disable-next-line visor/comments -- the terminal sends Ctrl-C to the whole foreground process group
  // The foreground command gets Ctrl-C too and ends the action, so this process only waits for it.
  const interrupt = () => {};

  const terminate = (signal: NodeJS.Signals) => {
    restore();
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

const ownedByManaged = async (workspace: string) =>
  (await isContainer(workspace)) || (await status(workspace)).running;

export const withRoutes = async <T>(
  { workspace, provider, ports, run = runContainer, probe = traefikProbe }: RouteOptions,
  action: (routes: LentRoutes) => Promise<T>,
): Promise<T> => {
  const routing = (await findGitDir(workspace)) ? await readRouting(workspace) : undefined;

  if (!routing || !Object.keys(ports).length) return action({ state: 'unrouted' });

  if (await ownedByManaged(workspace)) return action({ state: 'managed' });

  const path = routeFile(routing.key);
  const previous = await readContents(path);
  let restore = () => {};

  const endpoints = Object.entries(ports).map(([service, port]) => ({
    service,
    port,
    origin: serviceOrigin(provider, routing, service, port),
  }));

  try {
    await ensureProxy(run);

    const desired = await writeRoutes(routing, endpoints);

    restore = restorer(path, previous, readFileSync(path, 'utf8'));
    await awaitRoutes(desired, run, probe);
  } catch (error) {
    restore();

    return action({ state: 'failed', error: errorMessage(error) });
  }

  const release = holdSignals(restore);

  try {
    return await action({ state: 'served', endpoints });
  } finally {
    release();
    restore();
  }
};
