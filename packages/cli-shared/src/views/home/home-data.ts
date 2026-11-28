import { queryOptions } from '@tanstack/react-query';
import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { buildRepo } from '@visor/cli-shared/features/github/api';
import { fetchNeedsYouPulls } from '@visor/cli-shared/features/github/pulls';
import type { ManagedClient } from '@visor/cli-shared/managed/client';
import { runningWorkspaces } from '@visor/cli-shared/managed/workspaces/services';
import { queryClient } from '@visor/cli-shared/query-client';
import { resultData } from '@visor/cli-shared/types/result';
import type { ManagedEndpoint, ManagedPhone } from '@visor/shared/managed-services';

// Home reads again only after a minute, so moving along the rail doesn't call gh and Jira each time.
const STALE_MS = 60_000;

/** The owner's PRs and review requests in the definition's repository, or the checkout's; null outside one. */
export const pullsQuery = (repository?: string) =>
  queryOptions({
    queryKey: ['home', 'pulls', repository ?? 'checkout'],
    queryFn: async () => {
      const repo = await buildRepo(repository);

      return repo.ok ? resultData(await fetchNeedsYouPulls(repo.data)) : null;
    },
    staleTime: STALE_MS,
  });

export const jiraQuery = (load: NonNullable<AppDefinition['jira']>['issues']) =>
  queryOptions({
    queryKey: ['home', 'jira'],
    queryFn: async () => resultData(await load()),
    staleTime: STALE_MS,
  });

export type RunningWorktree = {
  workspace: string;
  services: ManagedEndpoint[];
  phone?: ManagedPhone[];
  /** Set for a dev container's stack. */
  container?: { project: string };
};

// Docker knows which worktrees have containers up; each one's own status says what it serves.
const runningContainers = async (managed: ManagedClient) =>
  (
    await Promise.all(
      (await managed.docker.workspaces()).map((workspace) =>
        managed.status(workspace).then(
          (status) => (status.running ? [{ workspace, ...status }] : []),
          () => [],
        ),
      ),
    )
  ).flat();

/** Every managed worktree with services running: on the host, then in dev containers. */
export const worktreesQuery = (managed: ManagedClient) =>
  queryOptions({
    queryKey: ['home', 'worktrees'],
    queryFn: async (): Promise<RunningWorktree[]> => {
      const [host, containers] = await Promise.all([
        runningWorkspaces(),
        runningContainers(managed),
      ]);

      return [...host, ...containers];
    },
    staleTime: 10_000,
  });

/** Starts Home's reads while the splash plays. */
export const prefetchHome = (definition: AppDefinition, managed: ManagedClient) => {
  void queryClient.prefetchQuery(pullsQuery(definition.githubRepo));
  void queryClient.prefetchQuery(worktreesQuery(managed));

  if (definition.jira) void queryClient.prefetchQuery(jiraQuery(definition.jira.issues));
};
