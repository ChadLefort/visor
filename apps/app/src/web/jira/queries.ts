import { queryOptions } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { JiraApp } from '~/server/jira/route';

const jira = hc<JiraApp>('/api').jira;

export const issues = jira.issues;

export const boards = jira.boards;

export const connection = jira.connection;

export const readAssignable = (key: string, query: string, signal?: AbortSignal) =>
  call(issues[':key'].users.$get({ param: { key }, query: { q: query } }, { init: { signal } }));

export const JIRA_ASSIGNED_KEY = ['jira-assigned'] as const;

export const BOARD_ISSUES_KEY = ['jira', 'board'] as const;

export const boardIssuesOptions = (board?: number | null) =>
  queryOptions({
    queryKey: [...BOARD_ISSUES_KEY, board ?? 'default'],
    queryFn: ({ signal }) =>
      call(
        issues.board.$get(
          { query: board === null || board === undefined ? {} : { board: String(board) } },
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
          { query: board === null || board === undefined ? {} : { board: String(board) } },
          { init: { signal } },
        ),
      ),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });

export const suggestionsOptions = (board?: number | null) =>
  queryOptions({
    queryKey: [...boardIssuesOptions(board).queryKey, 'suggestions'],
    queryFn: ({ signal }) =>
      call(
        issues.suggestions.$get(
          { query: board === null || board === undefined ? {} : { board: String(board) } },
          { init: { signal } },
        ),
      ),
    staleTime: 60_000,
  });

export const SEARCH_KEY = ['jira', 'search'] as const;

export const searchOptions = (query: string) =>
  queryOptions({
    queryKey: [...SEARCH_KEY, query],
    queryFn: ({ signal }) =>
      call(issues.search.$get({ query: { q: query } }, { init: { signal } })),
    enabled: Boolean(query),
    staleTime: 60_000,
  });

export const ISSUE_KEY = ['jira', 'issue'] as const;

export const issueOptions = (key: string) =>
  queryOptions({
    queryKey: [...ISSUE_KEY, key],
    queryFn: ({ signal }) => call(issues[':key'].$get({ param: { key } }, { init: { signal } })),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });

const TRANSITIONS_KEY = ['jira', 'transitions'] as const;

export const transitionsOptions = (key: string, status: string) =>
  queryOptions({
    queryKey: [...TRANSITIONS_KEY, key, status],
    queryFn: ({ signal }) =>
      call(issues[':key'].transitions.$get({ param: { key } }, { init: { signal } })),
    staleTime: 60_000,
  });

const ASSIGNABLE_KEY = ['jira', 'users'] as const;

export const assignableOptions = (key: string, query: string) =>
  queryOptions({
    queryKey: [...ASSIGNABLE_KEY, key, query],
    queryFn: ({ signal }) => readAssignable(key, query, signal),
    staleTime: 60_000,
  });
