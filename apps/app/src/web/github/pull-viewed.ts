import { queryOptions, useQuery } from '@tanstack/react-query';
import { GithubViewedInputSchema } from '@visor/shared/github/github';
import type { GithubViewedFiles } from '@visor/shared/github/github';
import { call } from '@visor/ui/api';
import type * as z from 'zod/mini';

import type { ViewedMarks } from '~/web/diff/DiffBrowser';
import { useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

import { github, GITHUB_KEYS, pullParam } from './queries';

type PullRef = { repository: string; number: number };

type ViewedChange = z.output<typeof GithubViewedInputSchema>;

const viewed = github.pulls[':owner'][':name'][':number'].viewed;

export const pullViewedOptions = ({ repository, number }: PullRef) =>
  queryOptions({
    queryKey: [...GITHUB_KEYS.pullViewed, repository, number],
    queryFn: ({ signal }) =>
      call(viewed.$get({ param: pullParam(repository, number) }, { init: { signal } })),
    staleTime: 30_000,
  });

const applied = (paths: readonly string[], changes: readonly ViewedChange[]) =>
  changes.reduce(
    (marked, { path, viewed: on }) => (on ? marked.add(path) : (marked.delete(path), marked)),
    new Set(paths),
  );

export const usePullViewed = (pull: PullRef): ViewedMarks => {
  const options = pullViewedOptions(pull);
  const { data } = useQuery(options);

  const { pending, push } = useOptimisticChanges({
    mutationKey: options.queryKey,
    schema: GithubViewedInputSchema,
    send: (change: ViewedChange) =>
      call(viewed.$post({ param: pullParam(pull.repository, pull.number), json: change })),
    confirm: async (client, change) => {
      await client.cancelQueries({ queryKey: options.queryKey });
      client.setQueryData<GithubViewedFiles>(options.queryKey, (current) => ({
        paths: [...applied(current?.paths ?? [], [change])],
      }));
    },
    failed: ({ path, viewed: on }) => `mark ${path} ${on ? 'viewed' : 'not viewed'}`,
    retry: true,
    refresh: (client) => client.invalidateQueries({ queryKey: options.queryKey }),
  });

  const marked = applied(data?.paths ?? [], pending);

  return {
    has: (name) => marked.has(name),
    set: (path, on) => push({ path, viewed: on }),
  };
};
