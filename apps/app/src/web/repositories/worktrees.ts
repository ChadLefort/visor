import { queryOptions } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { RepositoriesApp } from '~/server/repositories/route';

const repositories = hc<RepositoriesApp>('/api').repositories;

/** A repository's worktrees, read when a new chat in it opens. */
export const worktreesOptions = (path: string) =>
  queryOptions({
    queryKey: ['repositories', 'worktrees', path],
    queryFn: ({ signal }) =>
      call(repositories.worktrees.$get({ query: { path } }, { init: { signal } })),
    staleTime: 30_000,
  });
