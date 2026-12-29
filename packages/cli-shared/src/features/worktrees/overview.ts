import { basename } from 'node:path';

import { errorMessage } from '@visor/cli-shared/error-message';
import type { ManagedClient } from '@visor/cli-shared/managed/client';
import { findGitDir } from '@visor/cli-shared/managed/git-dir';
import {
  proxyStatus,
  readRouteFiles,
  readRouting,
  removeRouteFiles,
  serviceOrigin,
} from '@visor/cli-shared/managed/proxy/proxy';
import type { Routing } from '@visor/cli-shared/managed/proxy/proxy';
import { vmStateOf } from '@visor/cli-shared/managed/vms/vm-workspace';
import {
  describeWorkspace,
  runningWorkspaces,
} from '@visor/cli-shared/managed/workspaces/services';
import { ownsProcess } from '@visor/cli-shared/process/process-owner';
import { runCapture } from '@visor/cli-shared/process/shell';
import { listVms } from '@visor/cli-shared/vms/devvm';
import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import type { ManagedResult } from '@visor/shared/cli/managed-protocol';
import type { ManagedEndpoint } from '@visor/shared/cli/managed-services';

import { listWorktrees } from './git';
import type { Worktree } from './git';

type RouteFile = Awaited<ReturnType<typeof readRouteFiles>>[number];

export type ServiceRoute = {
  service: string;
  host?: string;
  server?: 'managed' | 'terminal';
  pid?: number;
};

type ModedWorktree = Worktree &
  Awaited<ReturnType<typeof vmStateOf>> & { mode: WorkspaceRuntime | 'new'; ownCopy: boolean };

export type RoutedWorktree = ModedWorktree & {
  status?: ManagedResult<'status'>;
  error?: string;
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

export const runningServices = (status: ManagedResult<'status'> | undefined) => [
  ...new Set(status?.services.map((endpoint) => endpoint.service)),
];

// oxlint-disable-next-line visor/comments -- every visor and repository on this machine writes to the one route directory
// Route files are shared by every repository's worktrees, so live ones elsewhere aren't orphans.
const keysInUseElsewhere = async () => {
  const routings = await Promise.all(
    (await runningWorkspaces()).map(({ workspace }) =>
      readRouting(workspace).catch(() => undefined),
    ),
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
  worktree: ModedWorktree,
  catalog: string[],
  hosts: Awaited<ReturnType<ManagedClient['hosts']>>,
  files: RouteFile[],
) => {
  const routing = await readRouting(worktree.path).catch(() => undefined);

  const { status, error } = await managed.status(worktree.path).then(
    (status) => ({ status, error: undefined }),
    (error: unknown) => ({ status: undefined, error: errorMessage(error) }),
  );

  const running = runningServices(status);
  const own = routing ? files.filter(({ key }) => key === routing.key) : [];

  // oxlint-disable-next-line visor/comments -- managed stacks write their route files without an owner, unlike terminal runs
  // A file with no owner is the managed stack's, so it's stale once the stack serves none of it. A worktree
  // whose status is unknown keeps its routes, as does an older single file while any service runs.
  const stale = error
    ? []
    : own.filter(
        (file) =>
          !file.owner &&
          !file.inVm &&
          (fileService(file) ? !running.includes(fileService(file)) : !running.length),
      );

  return {
    worktree: {
      ...worktree,
      status,
      error,
      running,
      services: serviceRoutes(catalog, hosts, routing, status?.services ?? [], own),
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

const withMode = async (worktree: Worktree) => {
  const { mode } = await describeWorkspace(worktree.path).catch(() => ({ mode: 'new' as const }));

  const vm = await vmStateOf(worktree.path).catch(() => ({
    ownVm: false,
    unfinished: false,
  }));

  return { ...worktree, mode, ...vm };
};

const mainCheckout = async (repo: string): Promise<Worktree> => {
  const branch = await runCapture('git', [
    '-C',
    repo,
    'symbolic-ref',
    '--quiet',
    '--short',
    'HEAD',
  ]);

  return { name: basename(repo), path: repo, branch: branch.stdout.trim() || '(detached)' };
};

const withCopies = async (
  worktrees: Awaited<ReturnType<typeof withMode>>[],
): Promise<ModedWorktree[]> => {
  const vms = worktrees.some(({ ownVm }) => ownVm) ? await listVms().catch(() => []) : [];

  return worktrees.map((worktree) => ({
    ...worktree,
    ownCopy: worktree.ownVm && vms.some((vm) => vm.clone && vm.folder === worktree.path),
  }));
};

export const loadWorktrees = async (
  managed: ManagedClient,
  repo: string,
  worktreesRoot: string,
) => {
  const [state, all, worktrees, elsewhere, catalog, hosts] = await Promise.all([
    managed.docker
      .ready()
      .then(async (ready) =>
        ready ? (await proxyStatus(managed.docker.run)).state : ('no-docker' as const),
      ),
    readRouteFiles(),
    Promise.all([mainCheckout(repo), listWorktrees(repo, worktreesRoot)]).then(([main, linked]) =>
      Promise.all([main, ...linked].map(withMode)).then(withCopies),
    ),
    keysInUseElsewhere(),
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
    proxy: state,
    catalog,
    worktrees: loaded.map(({ worktree }) => worktree),
    others: await groupStale(
      unclaimed.filter((_, index) => live[index]),
      async () => 'stale',
    ),
    stale,
  };
};

export type WorktreesOverview = Awaited<ReturnType<typeof loadWorktrees>>;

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
  const current = (await loadWorktrees(managed, repo, worktreesRoot)).stale.find(
    ({ key }) => key === shown.key,
  );

  await removeRouteFiles(current?.files.filter((name) => shown.files.includes(name)) ?? []);
};
