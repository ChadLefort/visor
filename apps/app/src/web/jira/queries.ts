import { queryOptions } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { JiraApp } from '@/server/jira/route';

const jira = hc<JiraApp>('/api').jira;

export const issues = jira.issues;

export const boards = jira.boards;

export const connection = jira.connection;

/** The people an issue can be assigned to or mention, matching `query`. */
export const readAssignable = (key: string, query: string, signal?: AbortSignal) =>
  call(issues[':key'].users.$get({ param: { key }, query: { q: query } }, { init: { signal } }));

/** Every board's issues, for refreshing them all after a change. */
export const BOARD_ISSUES_KEY = ['jira', 'board'] as const;

/** A board's issues, by Jira's id; none for the default board. */
export const boardIssuesOptions = (board?: number | null) =>
  queryOptions({
    queryKey: [...BOARD_ISSUES_KEY, board ?? 'default'],
    queryFn: ({ signal }) =>
      call(
        issues.board.$get(
          { query: board == null ? {} : { board: String(board) } },
          { init: { signal } },
        ),
      ),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });

/**
 * A board's sub-tasks, each with its parent. Under the board's own key, so a move or a change to
 * its issues reaches them too.
 */
export const boardSubtasksOptions = (board?: number | null) =>
  queryOptions({
    queryKey: [...boardIssuesOptions(board).queryKey, 'subtasks'],
    queryFn: ({ signal }) =>
      call(
        issues.board.subtasks.$get(
          { query: board == null ? {} : { board: String(board) } },
          { init: { signal } },
        ),
      ),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });

export const searchOptions = (query: string) =>
  queryOptions({
    queryKey: ['jira', 'search', query],
    queryFn: ({ signal }) =>
      call(issues.search.$get({ query: { q: query } }, { init: { signal } })),
    enabled: Boolean(query),
    staleTime: 60_000,
  });

export const issueOptions = (key: string) =>
  queryOptions({
    queryKey: ['jira', 'issue', key],
    queryFn: ({ signal }) => call(issues[':key'].$get({ param: { key } }, { init: { signal } })),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });

// Read when the status menu opens; the choices depend on where the issue is now.
export const transitionsOptions = (key: string, status: string) =>
  queryOptions({
    queryKey: ['jira', 'transitions', key, status],
    queryFn: ({ signal }) =>
      call(issues[':key'].transitions.$get({ param: { key } }, { init: { signal } })),
    staleTime: 60_000,
  });

export const assignableOptions = (key: string, query: string) =>
  queryOptions({
    queryKey: ['jira', 'users', key, query],
    queryFn: ({ signal }) => readAssignable(key, query, signal),
    staleTime: 60_000,
  });
