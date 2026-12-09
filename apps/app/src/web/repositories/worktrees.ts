import { queryOptions } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { RepositoriesApp } from '~/server/repositories/route';

const repositories = hc<RepositoriesApp>('/api').repositories;

const worktreesKey = (path: string) => ['repositories', 'worktrees', path] as const;

export const worktreesOptions = (path: string) =>
  queryOptions({
    queryKey: worktreesKey(path),
    queryFn: ({ signal }) =>
      call(repositories.worktrees.$get({ query: { path } }, { init: { signal } })),
    staleTime: 30_000,
  });
