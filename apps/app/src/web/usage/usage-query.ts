import { queryOptions } from '@tanstack/react-query';
import { USAGE_LOADING_POLL_MS } from '@visor/shared/models/provider-usage';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { ModelsApp } from '~/server/models/route';

const models = hc<ModelsApp>('/api');

export const USAGE_KEY = ['usage'] as const;

export const usageQuery = queryOptions({
  queryKey: USAGE_KEY,
  queryFn: ({ signal }) => call(models.usage.$get(undefined, { init: { signal } })),
  // The backend caches each provider for minutes, so polling only picks up finished reads.
  refetchInterval: (query) =>
    query.state.data?.some((item) => item.state === 'loading') ? USAGE_LOADING_POLL_MS : 60_000,
});

export const refreshUsage = () => call(models.usage.refresh.$post());
