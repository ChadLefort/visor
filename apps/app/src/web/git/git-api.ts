import { infiniteQueryOptions, type QueryClient, queryOptions } from '@tanstack/react-query';
import {
  GIT_ROUTES,
  type GIT_SIDES,
  type GitAction,
  type GitActionRequest,
  type GitAsk,
  type GitAuthorsPage,
  type GitGraphQuery,
  type GitRefsPage,
  type GitTarget,
} from '@visor/shared/git';
import { ApiError, post, request } from '@visor/ui/api';
import type * as z from 'zod/mini';

type Query = Record<string, string | number | boolean | readonly string[] | undefined>;

type Route<T> = { path: string; answer: z.core.$ZodType<T> };

const address = (path: string, target: GitTarget, query: Query = {}) => {
  const params = new URLSearchParams(
    'key' in target ? { key: target.key } : { folder: target.folder },
  );

  for (const [name, value] of Object.entries(query)) {
    if (value === undefined) continue;

    for (const item of typeof value === 'object' ? value : [value])
      params.append(name, String(item));
  }

  return `${path}?${params}`;
};

const read = <T>(route: Route<T>, target: GitTarget, query?: Query, signal?: AbortSignal) =>
  request(address(route.path, target, query), route.answer, { signal });

const send = <T>(route: Route<T>, target: GitTarget, body: unknown) =>
  post(address(route.path, target), route.answer, body);

/** Every read about one checkout starts with this, so an action refreshes them all at once. */
const gitKey = (target: GitTarget) =>
  ['git', 'key' in target ? `key:${target.key}` : `folder:${target.folder}`] as const;

const POLL_MS = 4000;

const FAILING_POLL_MS = 30_000;

/**
 * A checkout's status, read again every few seconds wherever it shows, so an agent's edits and an
 * action from another view land everywhere. A poll of a read with nothing to show puts the skeleton
 * back over its error, so a status that never loaded waits for Try again; one that has loaded polls
 * slowly while it fails.
 */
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
    // A commit never changes.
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

/** The graph's cursor is gone or its refs moved: it starts again from its first page. */
export const graphStartsOver = (error: unknown) =>
  error instanceof ApiError && error.status === 409;

export const gitCalls = (target: GitTarget) => ({
  preview: (action: GitAction) => send(GIT_ROUTES.preview, target, action),
  act: (body: GitActionRequest) => send(GIT_ROUTES.action, target, body),
  undo: (id: string, override = false) => send(GIT_ROUTES.undo, target, { id, override }),
  ask: (asked: GitAsk) => send(GIT_ROUTES.ask, target, asked),
});

/** Reads everything about the checkout again, after something here or elsewhere changed it. */
export const refreshGit = (client: QueryClient, target: GitTarget) =>
  client.invalidateQueries({ queryKey: gitKey(target) });
