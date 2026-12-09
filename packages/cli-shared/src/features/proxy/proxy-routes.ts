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
  stopProxy,
} from '@visor/cli-shared/managed/proxy/proxy';
import { runningWorkspaces } from '@visor/cli-shared/managed/workspaces/services';

export type RoutedWorktree = DevWorktree & { key: string; hosts: string[]; services: string[] };

export type OrphanRoutes = { key: string; hosts: string[]; workspace?: string };

const routingKey = async (workspace: string) =>
  (await readRouting(workspace).catch(() => undefined))?.key;

const withStatus = async (managed: ManagedClient, worktree: DevWorktree) => {
  if (worktree.status || worktree.error) return worktree;

  return managed.status(worktree.path).then(
    (status) => ({ ...worktree, status }),
    (error: unknown) => ({ ...worktree, error: errorMessage(error) }),
  );
};

const servedHosts = (worktree: DevWorktree) =>
  worktree.status?.running
    ? worktree.status.services
        .map(({ origin }) => new URL(origin).hostname)
        .filter((hostname) => hostname.endsWith('.localhost'))
    : [];

// oxlint-disable-next-line visor/comments -- every visor and repository on this machine writes to the one route directory
// Route files are shared by every repository's worktrees, so live ones elsewhere aren't orphans.
const keysInUseElsewhere = async (managed: ManagedClient) => {
  const workspaces = [
    ...(await runningWorkspaces()).map(({ workspace }) => workspace),
    ...(await managed.docker.workspaces()),
  ];

  return (await Promise.all(workspaces.map(routingKey))).filter(Boolean);
};

export const loadProxy = async (managed: ManagedClient, repo: string, worktreesRoot: string) => {
  const [status, files, worktrees, elsewhere] = await Promise.all([
    proxyStatus(managed.docker.run),
    readRouteFiles(),
    listDevWorktrees(managed, repo, worktreesRoot),
    keysInUseElsewhere(managed),
  ]);

  const hostsByKey = new Map(files.map(({ key, hosts }) => [key, hosts]));

  const routed = await Promise.all(
    worktrees.map(async (worktree): Promise<RoutedWorktree[]> => {
      const key = await routingKey(worktree.path);

      if (!key) return [];

      const current = await withStatus(managed, worktree);
      const hosts = new Set([...(hostsByKey.get(key) ?? []), ...servedHosts(current)]);

      return [
        { ...current, key, hosts: [...hosts].sort(), services: runningServices(current.status) },
      ];
    }),
  );

  const claimed = new Set([...routed.flat().map(({ key }) => key), ...elsewhere]);

  const unclaimed = await Promise.all(
    files
      .filter(({ key }) => !claimed.has(key))
      .map(async (file) => ({
        ...file,
        live: file.workspace !== undefined && (await findGitDir(file.workspace)) !== undefined,
      })),
  );

  return {
    state: status.state,
    dashboard: status.dashboard,
    worktrees: routed.flat(),
    others: unclaimed.filter(({ live }) => live),
    orphans: unclaimed.filter(({ live }) => !live),
  };
};

export type ProxyOverview = Awaited<ReturnType<typeof loadProxy>>;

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
