import { queryOptions } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { ModelsApp } from '~/server/models/route';

const models = hc<ModelsApp>('/api');

/** The start of every usage query's key, so a change to an account's usage refreshes them all. */
export const USAGE_KEY = ['usage'] as const;

/** Every signed-in provider's account usage, which the backend reads every few minutes. */
export const usageQuery = queryOptions({
  queryKey: USAGE_KEY,
  queryFn: ({ signal }) => call(models.usage.$get(undefined, { init: { signal } })),
  // The backend caches each provider for minutes, so polling only picks up finished reads.
  refetchInterval: (query) =>
    query.state.data?.some((item) => item.state === 'loading') ? 2000 : 60_000,
});

export const refreshUsage = () => call(models.usage.refresh.$post());
