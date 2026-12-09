import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { GIT_ROUTES } from '@visor/shared/git/git';
import type {
  GIT_SIDES,
  GitAction,
  GitActionRequest,
  GitAsk,
  GitAuthorsPage,
  GitCommitMessageRequest,
  GitGraphQuery,
  GitRefsPage,
  GitTarget,
} from '@visor/shared/git/git';
import { ApiError, request } from '@visor/ui/api';
import type * as z from 'zod/mini';

import { workspaceDiffKey } from '~/web/diff/useWorkspaceDiff';

type Query = Record<string, string | number | boolean | readonly string[] | undefined>;

type Route<T> = { path: string; answer: z.core.$ZodType<T> };

const address = (path: string, target: GitTarget, query: Query = {}) => {
  const params = new URLSearchParams(
    'key' in target ? { key: target.key } : { folder: target.folder },
  );

  for (const [name, value] of Object.entries(query)) {
    if (value === undefined) continue;

    for (const item of typeof value === 'object' ? value : [value]) {
      params.append(name, String(item));
    }
  }

  return `${path}?${params}`;
};

const read = <T>(route: Route<T>, target: GitTarget, query?: Query, signal?: AbortSignal) =>
  request(address(route.path, target, query), route.answer, { signal });

const send = <T>(route: Route<T>, target: GitTarget, body: unknown, signal?: AbortSignal) =>
  request(address(route.path, target), route.answer, {
    method: 'POST',
    body: JSON.stringify(body),
    signal,
  });

export const gitTargetKey = (target: GitTarget) =>
  'key' in target ? `key:${target.key}` : `folder:${target.folder}`;

const gitKey = (target: GitTarget) => ['git', gitTargetKey(target)] as const;

const POLL_MS = 4000;

const FAILING_POLL_MS = 30_000;

export const statusQuery = (target: GitTarget) =>
  queryOptions({
    queryKey: [...gitKey(target), 'status'],
    queryFn: ({ signal }) => read(GIT_ROUTES.status, target, {}, signal),
    staleTime: 5000,
    refetchInterval: ({ state }) => {
      if (!state.fetchFailureCount) return POLL_MS;

      return state.data ? FAILING_POLL_MS : false;
    },
  });

export type GitSide = (typeof GIT_SIDES)[number];

export const fileDiffQuery = (target: GitTarget, path: string, side: GitSide) =>
  queryOptions({
    queryKey: [...gitKey(target), 'file', side, path],
    queryFn: ({ signal }) => read(GIT_ROUTES.file, target, { path, side }, signal),
  });

export const commitQuery = (target: GitTarget, id: string) =>
  queryOptions({
    queryKey: [...gitKey(target), 'commit', id],
    queryFn: ({ signal }) => read(GIT_ROUTES.commit, target, { id }, signal),
    staleTime: Infinity,
  });

export const commitFileQuery = (target: GitTarget, id: string, path: string) =>
  queryOptions({
    queryKey: [...gitKey(target), 'commit', id, path],
    queryFn: ({ signal }) => read(GIT_ROUTES.commitFile, target, { id, path }, signal),
    staleTime: Infinity,
  });

export type GraphFilters = Partial<Omit<GitGraphQuery, 'cursor'>>;

export const graphQuery = (target: GitTarget, filters: GraphFilters) =>
  infiniteQueryOptions({
    queryKey: [...gitKey(target), 'graph', filters],
    queryFn: ({ pageParam, signal }) =>
      read(GIT_ROUTES.graph, target, { ...filters, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.cursor ?? undefined,
    retry: false,
  });

export const refsQuery = (target: GitTarget, kind: 'branch' | 'remote' | 'tag', query = '') =>
  infiniteQueryOptions({
    queryKey: [...gitKey(target), 'refs', kind, query],
    queryFn: ({ pageParam, signal }): Promise<GitRefsPage> =>
      read(GIT_ROUTES.refs, target, { kind, query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.cursor ?? undefined,
  });

export const authorsQuery = (target: GitTarget, query = '') =>
  infiniteQueryOptions({
    queryKey: [...gitKey(target), 'authors', query],
    queryFn: ({ pageParam, signal }): Promise<GitAuthorsPage> =>
      read(GIT_ROUTES.authors, target, { query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.cursor ?? undefined,
  });

export const graphStartsOver = (error: unknown) =>
  error instanceof ApiError && error.status === 409;

export const gitCalls = (target: GitTarget) => ({
  preview: (action: GitAction) => send(GIT_ROUTES.preview, target, action),
  act: (body: GitActionRequest) => send(GIT_ROUTES.action, target, body),
  undo: (id: string) => send(GIT_ROUTES.undo, target, { id, override: false }),
  ask: (asked: GitAsk) => send(GIT_ROUTES.ask, target, asked),
  commitMessage: (body: GitCommitMessageRequest = {}, signal?: AbortSignal) =>
    send(GIT_ROUTES.commitMessage, target, body, signal),
});

export const refreshGit = (client: QueryClient, target: GitTarget) =>
  Promise.all([
    client.invalidateQueries({ queryKey: gitKey(target) }),
    ...('key' in target
      ? [client.invalidateQueries({ queryKey: workspaceDiffKey(target.key) })]
      : []),
  ]);
