import { keepPreviousData, type QueryClient, queryOptions } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { GithubApp } from '@/server/github/route';
import { NEEDS_KEY } from '@/web/data/query-keys';

export const github = hc<GithubApp>('/api').github;

export const repositoryParam = (repository: string) => {
  const [owner = '', name = ''] = repository.split('/');

  return { owner, name };
};

export const pullParam = (repository: string, number: number) => ({
  ...repositoryParam(repository),
  number: String(number),
});

const pull = github.pulls[':owner'][':name'][':number'];

// gh reads cost a process each, so lists refresh every minute.
export const pullsOptions = queryOptions({
  queryKey: ['github', 'pulls'],
  queryFn: ({ signal }) => call(github.pulls.$get({ query: {} }, { init: { signal } })),
  staleTime: 30_000,
  refetchInterval: 60_000,
  meta: { links: true },
});

// Read only when chosen and never polled, under a key the open list's invalidations miss.
export const pullHistoryOptions = (state: 'merged' | 'closed') =>
  queryOptions({
    queryKey: ['github', 'pull-history', state],
    queryFn: ({ signal }) => call(github.pulls.$get({ query: { state } }, { init: { signal } })),
    staleTime: 10 * 60_000,
    refetchInterval: false,
    meta: { links: true },
  });

// The command palette's search, which keeps the last answer on screen while the next one runs.
export const searchPullsOptions = (query: string) =>
  queryOptions({
    queryKey: ['github', 'search', query],
    queryFn: ({ signal }) =>
      call(github.pulls.search.$get({ query: { q: query } }, { init: { signal } })),
    enabled: Boolean(query),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

/**
 * People to ask for a review: GitHub's suggestions until a search, then whoever matches. A
 * repository's people change rarely, so the picker opens on the last answer for a few minutes.
 */
export const reviewerCandidatesOptions = (repository: string, number: number, query: string) =>
  queryOptions({
    queryKey: ['github', 'reviewer-candidates', repository, number, query],
    queryFn: ({ signal }) =>
      call(
        pull['reviewer-candidates'].$get(
          { param: pullParam(repository, number), query: { q: query } },
          { init: { signal } },
        ),
      ),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

/** A pull request's hot spots and the start of its diff, read as a chat about it starts. */
export const readPullReview = (repository: string, number: number) =>
  call(pull.review.$get({ param: pullParam(repository, number) }));

export const pullOptions = (repository: string, number: number) =>
  queryOptions({
    queryKey: ['github', 'pull', repository, number],
    queryFn: ({ signal }) =>
      call(pull.$get({ param: pullParam(repository, number) }, { init: { signal } })),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

// Found through GitHub search, so it refreshes like the Jira issue it sits beside.
export const ticketPullsOptions = (ticket: string) =>
  queryOptions({
    queryKey: ['github', 'ticket', ticket],
    queryFn: ({ signal }) =>
      call(github.tickets[':key'].pulls.$get({ param: { key: ticket } }, { init: { signal } })),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });

/**
 * After a change to a pull request: it, the lists it shows in, the tickets it's linked to and Needs
 * you.
 */
export const invalidatePull = (client: QueryClient, repository: string, number: number) =>
  Promise.all([
    client.invalidateQueries({ queryKey: pullOptions(repository, number).queryKey }),
    client.invalidateQueries({ queryKey: pullsOptions.queryKey }),
    client.invalidateQueries({ queryKey: ['github', 'search'] }),
    client.invalidateQueries({ queryKey: ['github', 'ticket'] }),
    client.invalidateQueries({ queryKey: NEEDS_KEY }),
  ]);

// The repository's labels change rarely, so the picker reads them again only after ten minutes.
export const labelsOptions = (repository: string) =>
  queryOptions({
    queryKey: ['github', 'labels', repository],
    queryFn: ({ signal }) =>
      call(
        github.repos[':owner'][':name'].labels.$get(
          { param: repositoryParam(repository) },
          { init: { signal } },
        ),
      ),
    staleTime: 10 * 60_000,
  });

export const runsOptions = queryOptions({
  queryKey: ['github', 'runs'],
  queryFn: ({ signal }) => call(github.runs.$get(undefined, { init: { signal } })),
  staleTime: 30_000,
  refetchInterval: 60_000,
});

export const runOptions = (repository: string, id: number) =>
  queryOptions({
    queryKey: ['github', 'run', repository, id],
    queryFn: ({ signal }) =>
      call(
        github.runs[':owner'][':name'][':id'].$get(
          { param: { ...repositoryParam(repository), id: String(id) } },
          { init: { signal } },
        ),
      ),
    // A run in progress keeps updating its jobs and steps; a finished one can still be re-run.
    refetchInterval: (query) => (query.state.data?.run.state === 'running' ? 10_000 : 60_000),
  });

export const logOptions = (repository: string, job: number) =>
  queryOptions({
    queryKey: ['github', 'log', repository, job],
    queryFn: ({ signal }) =>
      call(
        github.jobs[':owner'][':name'][':id'].log.$get(
          { param: { ...repositoryParam(repository), id: String(job) } },
          { init: { signal } },
        ),
      ),
    staleTime: Infinity,
  });

// The pull request's patch, parsed into files the diff browser can show. `version` is when the pull
// request last changed, so a push reads the diff again while the old one stays on screen. The
// parser loads with the diff, so pages that only list pull requests skip the diff renderer.
export const pullDiffOptions = (repository: string, number: number, version?: string) =>
  queryOptions({
    queryKey: ['github', 'diff', repository, number, version],
    queryFn: async ({ signal }) => {
      const [{ patch }, { parsePatch }] = await Promise.all([
        call(pull.diff.$get({ param: pullParam(repository, number) }, { init: { signal } })),
        import('@/web/diff/parse-patch'),
      ]);

      return parsePatch(patch);
    },
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
