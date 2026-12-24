import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { RUN_POLL_MS } from '@visor/shared/ci/ci-timing';
import { splitRepository } from '@visor/shared/github/github';
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { GithubApp } from '~/server/github/route';
import { NEEDS_KEY } from '~/web/data/query-keys';

export const github = hc<GithubApp>('/api').github;

export const GITHUB_KEYS = {
  pulls: ['github', 'pulls'],
  pullHistory: ['github', 'pull-history'],
  everyPull: ['github', 'every-pull'],
  search: ['github', 'search'],
  reviewerCandidates: ['github', 'reviewer-candidates'],
  pull: ['github', 'pull'],
  pullViewed: ['github', 'pull-viewed'],
  ticket: ['github', 'ticket'],
  labels: ['github', 'labels'],
  runs: ['github', 'runs'],
  run: ['github', 'run'],
  log: ['github', 'log'],
  diff: ['github', 'diff'],
};

export const pullParam = (repository: string, number: number) => ({
  ...splitRepository(repository),
  number: String(number),
});

const pull = github.pulls[':owner'][':name'][':number'];

export const pullsOptions = queryOptions({
  queryKey: GITHUB_KEYS.pulls,
  queryFn: ({ signal }) => call(github.pulls.$get({ query: {} }, { init: { signal } })),
  staleTime: QUERY_TIMING.githubPulls.fresh,
  refetchInterval: QUERY_TIMING.githubPulls.every,
  meta: { links: true },
});

// Read only when chosen and never polled, under a key the open list's invalidations miss.
export const pullHistoryOptions = (state: 'merged' | 'closed') =>
  queryOptions({
    queryKey: [...GITHUB_KEYS.pullHistory, state],
    queryFn: ({ signal }) => call(github.pulls.$get({ query: { state } }, { init: { signal } })),
    staleTime: QUERY_TIMING.githubClosedPulls.fresh,
    refetchInterval: false,
    meta: { links: true },
  });

export const everyPullOptions = (state: 'open' | 'merged' | 'closed') =>
  queryOptions({
    queryKey: [...GITHUB_KEYS.everyPull, state],
    queryFn: ({ signal }) =>
      call(github.pulls.all.$get({ query: { state } }, { init: { signal } })),
    staleTime: QUERY_TIMING[state === 'open' ? 'githubPulls' : 'githubClosedPulls'].fresh,
    refetchInterval: state === 'open' ? QUERY_TIMING.githubPulls.every : false,
    meta: { links: true },
  });

// The command palette's search, which keeps the last answer on screen while the next one runs.
export const searchPullsOptions = (query: string) =>
  queryOptions({
    queryKey: [...GITHUB_KEYS.search, query],
    queryFn: ({ signal }) =>
      call(github.pulls.search.$get({ query: { q: query } }, { init: { signal } })),
    enabled: Boolean(query),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

export const reviewerCandidatesOptions = (repository: string, number: number, query: string) =>
  queryOptions({
    queryKey: [...GITHUB_KEYS.reviewerCandidates, repository, number, query],
    queryFn: ({ signal }) =>
      call(
        pull['reviewer-candidates'].$get(
          { param: pullParam(repository, number), query: { q: query } },
          { init: { signal } },
        ),
      ),
    staleTime: QUERY_TIMING.lookups.fresh,
    placeholderData: keepPreviousData,
  });

export const readPullChat = (repository: string, number: number, guided: boolean) =>
  call(
    pull.chat.$get({
      param: pullParam(repository, number),
      query: { kind: guided ? 'guided' : 'ask' },
    }),
  );

export const pullOptions = (repository: string, number: number) =>
  queryOptions({
    queryKey: [...GITHUB_KEYS.pull, repository, number],
    queryFn: ({ signal }) =>
      call(pull.$get({ param: pullParam(repository, number), query: {} }, { init: { signal } })),
    staleTime: QUERY_TIMING.githubPulls.fresh,
    refetchInterval: QUERY_TIMING.githubPulls.every,
  });

export const refreshPull = (client: QueryClient, repository: string, number: number) =>
  client
    .query({
      queryKey: pullOptions(repository, number).queryKey,
      queryFn: ({ signal }) =>
        call(
          pull.$get(
            { param: pullParam(repository, number), query: { fresh: '1' } },
            { init: { signal } },
          ),
        ),
      staleTime: 0,
    })
    .catch(() => {});

export const refreshPullCode = async (client: QueryClient, repository: string, number: number) => {
  await refreshPull(client, repository, number);
  await client.invalidateQueries({ queryKey: pullDiffOptions(repository, number).queryKey });
};

export const ticketPullsOptions = (ticket: string) =>
  queryOptions({
    queryKey: [...GITHUB_KEYS.ticket, ticket],
    queryFn: ({ signal }) =>
      call(github.tickets[':key'].pulls.$get({ param: { key: ticket } }, { init: { signal } })),
    staleTime: QUERY_TIMING.githubTicketPulls.fresh,
    refetchInterval: QUERY_TIMING.githubTicketPulls.every,
  });

export const invalidatePull = (client: QueryClient, repository: string, number: number) =>
  Promise.all([
    client.invalidateQueries({ queryKey: pullOptions(repository, number).queryKey }),
    client.invalidateQueries({ queryKey: pullsOptions.queryKey }),
    client.invalidateQueries({ queryKey: GITHUB_KEYS.everyPull }),
    client.invalidateQueries({ queryKey: GITHUB_KEYS.search }),
    client.invalidateQueries({ queryKey: GITHUB_KEYS.ticket }),
    client.invalidateQueries({ queryKey: NEEDS_KEY }),
  ]);

export const labelsOptions = (repository: string) =>
  queryOptions({
    queryKey: [...GITHUB_KEYS.labels, repository],
    queryFn: ({ signal }) =>
      call(
        github.repos[':owner'][':name'].labels.$get(
          { param: splitRepository(repository) },
          { init: { signal } },
        ),
      ),
    staleTime: 10 * 60_000,
  });

export const runsOptions = queryOptions({
  queryKey: GITHUB_KEYS.runs,
  queryFn: ({ signal }) => call(github.runs.$get(undefined, { init: { signal } })),
  staleTime: 30_000,
  refetchInterval: 60_000,
});

export const runOptions = (repository: string, id: number) =>
  queryOptions({
    queryKey: [...GITHUB_KEYS.run, repository, id],
    queryFn: ({ signal }) =>
      call(
        github.runs[':owner'][':name'][':id'].$get(
          { param: { ...splitRepository(repository), id: String(id) } },
          { init: { signal } },
        ),
      ),
    refetchInterval: (query) =>
      query.state.data?.run.state === 'running' ? RUN_POLL_MS.running : RUN_POLL_MS.idle,
  });

export const logOptions = (repository: string, job: number) =>
  queryOptions({
    queryKey: [...GITHUB_KEYS.log, repository, job],
    queryFn: ({ signal }) =>
      call(
        github.jobs[':owner'][':name'][':id'].log.$get(
          { param: { ...splitRepository(repository), id: String(job) } },
          { init: { signal } },
        ),
      ),
    staleTime: Infinity,
  });

export type PullCode = { head: string; base: string };

// The parser loads with the diff, so pages that only list pull requests skip the diff renderer.
export const pullDiffOptions = (repository: string, number: number, code?: PullCode) =>
  queryOptions({
    queryKey: [...GITHUB_KEYS.diff, repository, number, ...(code ? [code.head, code.base] : [])],
    queryFn: async ({ signal }) => {
      const [{ patch }, { parsePatch }] = await Promise.all([
        call(pull.diff.$get({ param: pullParam(repository, number) }, { init: { signal } })),
        import('~/web/diff/parse-patch'),
      ]);

      return parsePatch(patch);
    },
    staleTime: code ? Infinity : 0,
    placeholderData: keepPreviousData,
  });
