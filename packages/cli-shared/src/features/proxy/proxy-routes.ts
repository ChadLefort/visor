import { basename } from 'node:path';

import { errorMessage } from '@visor/cli-shared/error-message';
import {
  listDevWorktrees,
  runningServices,
  startContainer,
} from '@visor/cli-shared/features/dev-containers/dev-containers';
import type { DevWorktree } from '@visor/cli-shared/features/dev-containers/dev-containers';
import type { ManagedClient } from '@visor/cli-shared/managed/client';
import { findGitDir } from '@visor/cli-shared/managed/git-dir';
import {
  ensureProxy,
  proxyStatus,
  readRouteFiles,
  readRouting,
  removeRouteFiles,
  serviceOrigin,
  stopProxy,
} from '@visor/cli-shared/managed/proxy/proxy';
import type { Routing } from '@visor/cli-shared/managed/proxy/proxy';
import {
  describeWorkspace,
  runningWorkspaces,
} from '@visor/cli-shared/managed/workspaces/services';
import { ownsProcess } from '@visor/cli-shared/process/process-owner';
import { runCapture } from '@visor/cli-shared/process/shell';
import type { ManagedEndpoint } from '@visor/shared/cli/managed-services';

type RouteFile = Awaited<ReturnType<typeof readRouteFiles>>[number];

export type ServiceRoute = {
  service: string;
  host?: string;
  server?: 'managed' | 'terminal';
  pid?: number;
};

export type RoutedWorktree = DevWorktree & {
  host?: string;
  services: ServiceRoute[];
  running: string[];
};

export type StaleRoutes = {
  key: string;
  hosts: string[];
  workspace?: string;
  files: string[];
  reason: 'stale' | 'gone' | 'unknown';
};

const fileService = (file: RouteFile) => file.name.slice(file.key.length + 1, -'.yaml'.length);

const withStatus = async (managed: ManagedClient, worktree: DevWorktree) => {
  if (worktree.status || worktree.error) return worktree;

  return managed.status(worktree.path).then(
    (status) => ({ ...worktree, status }),
    (error: unknown) => ({ ...worktree, error: errorMessage(error) }),
  );
};

// oxlint-disable-next-line visor/comments -- every visor and repository on this machine writes to the one route directory
// Route files are shared by every repository's worktrees, so live ones elsewhere aren't orphans.
const keysInUseElsewhere = async (managed: ManagedClient) => {
  const workspaces = [
    ...(await runningWorkspaces()).map(({ workspace }) => workspace),
    ...(await managed.docker.workspaces()),
  ];

  const routings = await Promise.all(
    workspaces.map((workspace) => readRouting(workspace).catch(() => undefined)),
  );

  return routings.flatMap((routing) => (routing ? [routing.key] : []));
};

const serviceRoutes = (
  catalog: string[],
  hosts: Awaited<ReturnType<ManagedClient['hosts']>>,
  routing: Routing | undefined,
  served: ManagedEndpoint[],
  files: RouteFile[],
): ServiceRoute[] =>
  catalog.map((service) => {
    const file = files.find((item) => fileService(item) === service && item.owner);
    const endpoint = served.find((item) => item.service === service);

    if (endpoint) return { service, host: new URL(endpoint.origin).host, server: 'managed' };

    return {
      service,
      host: routing && new URL(serviceOrigin({ hosts }, routing, service, 0)).hostname,
      ...(file?.owner ? { server: 'terminal' as const, pid: file.owner.pid } : {}),
    };
  });

const loadWorktree = async (
  managed: ManagedClient,
  worktree: DevWorktree,
  catalog: string[],
  hosts: Awaited<ReturnType<ManagedClient['hosts']>>,
  files: RouteFile[],
) => {
  const routing = await readRouting(worktree.path).catch(() => undefined);
  const current = await withStatus(managed, worktree);
  const running = runningServices(current.status);
  const own = routing ? files.filter(({ key }) => key === routing.key) : [];

  // oxlint-disable-next-line visor/comments -- managed stacks write their route files without an owner, unlike terminal runs
  // A file with no owner is the managed stack's, so it's stale once the stack serves none of it. A worktree
  // whose status is unknown keeps its routes, as does an older single file while any service runs.
  const stale = current.error
    ? []
    : own.filter(
        (file) =>
          !file.owner &&
          (fileService(file) ? !running.includes(fileService(file)) : !running.length),
      );

  return {
    worktree: {
      ...current,
      host: routing?.host,
      running,
      services: serviceRoutes(catalog, hosts, routing, current.status?.services ?? [], own),
    },
    key: routing?.key,
    stale,
  };
};

const groupStale = (
  files: RouteFile[],
  reason: (workspace: string | undefined) => Promise<StaleRoutes['reason']>,
) =>
  Promise.all(
    [...new Set(files.map(({ key }) => key))].map(async (key): Promise<StaleRoutes> => {
      const group = files.filter((file) => file.key === key);
      const workspace = group.find((file) => file.workspace)?.workspace;

      return {
        key,
        hosts: group.flatMap(({ hosts }) => hosts).sort(),
        workspace,
        files: group.map(({ name }) => name),
        reason: await reason(workspace),
      };
    }),
  );

const exists = async (workspace: string | undefined) =>
  workspace !== undefined && (await findGitDir(workspace)) !== undefined;

const mainCheckout = async (repo: string): Promise<DevWorktree> => {
  const branch = await runCapture('git', [
    '-C',
    repo,
    'symbolic-ref',
    '--quiet',
    '--short',
    'HEAD',
  ]);

  const { mode } = await describeWorkspace(repo).catch(() => ({ mode: 'new' as const }));

  return { name: basename(repo), path: repo, branch: branch.stdout.trim() || '(detached)', mode };
};

export const loadProxy = async (managed: ManagedClient, repo: string, worktreesRoot: string) => {
  const [status, all, worktrees, elsewhere, catalog, hosts] = await Promise.all([
    proxyStatus(managed.docker.run),
    readRouteFiles(),
    Promise.all([mainCheckout(repo), listDevWorktrees(managed, repo, worktreesRoot)]).then(
      ([main, linked]) => [main, ...linked],
    ),
    keysInUseElsewhere(managed),
    managed.services(repo).then((services) => services.map(({ id }) => id)),
    managed.hosts(repo),
  ]);

  const alive = await Promise.all(all.map(async ({ owner }) => !owner || ownsProcess(owner)));
  const files = all.filter((_, index) => alive[index]);
  const ended = all.filter((_, index) => !alive[index]);

  const loaded = await Promise.all(
    worktrees.map((worktree) => loadWorktree(managed, worktree, catalog, hosts, files)),
  );

  const claimed = new Set([...loaded.flatMap(({ key }) => (key ? [key] : [])), ...elsewhere]);
  const unclaimed = files.filter(({ key }) => !claimed.has(key));
  const live = await Promise.all(unclaimed.map(({ workspace }) => exists(workspace)));

  const stale = await groupStale(
    [
      ...ended,
      ...loaded.flatMap((item) => item.stale),
      ...unclaimed.filter((_, index) => !live[index]),
    ],
    async (workspace) => ((await exists(workspace)) ? 'stale' : workspace ? 'gone' : 'unknown'),
  );

  return {
    state: status.state,
    dashboard: status.dashboard,
    worktrees: loaded.map(({ worktree }) => worktree),
    others: await groupStale(
      unclaimed.filter((_, index) => live[index]),
      async () => 'stale',
    ),
    stale,
  };
};

export type ProxyOverview = Awaited<ReturnType<typeof loadProxy>>;

export const staleLabel = ({ reason, workspace, key }: StaleRoutes) =>
  reason === 'unknown'
    ? `Routes from an unknown worktree ${key.slice(0, 8)}`
    : `${reason === 'gone' ? 'Orphaned' : 'Stale'} routes from ${basename(workspace ?? key)}`;

// oxlint-disable-next-line visor/comments -- another run can write a route file of the same name after the overview loads
/** Removes what is still stale in a group the overview showed, since a run may have taken its names since. */
export const removeStale = async (
  managed: ManagedClient,
  repo: string,
  worktreesRoot: string,
  shown: StaleRoutes,
) => {
  const current = (await loadProxy(managed, repo, worktreesRoot)).stale.find(
    ({ key }) => key === shown.key,
  );

  await removeRouteFiles(current?.files.filter((name) => shown.files.includes(name)) ?? []);
};

export const restartProxy = async (managed: ManagedClient) => {
  await stopProxy(managed.docker.run);
  await ensureProxy(managed.docker.run);
};

export const startWorktree = async (
  managed: ManagedClient,
  repo: string,
  worktree: DevWorktree,
  services: string[],
) => {
  if (worktree.mode === 'container') {
    await startContainer(managed, { repo, worktree, services }, () => {});

    return;
  }

  await managed.start({ workspace: worktree.path, services, mode: 'host' });
};
