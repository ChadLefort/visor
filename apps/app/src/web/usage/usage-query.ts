import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { USAGE_LOADING_POLL_MS } from '@visor/shared/models/provider-usage';
import type { UsageRange } from '@visor/shared/models/usage-history';
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { ModelsApp } from '~/server/models/route';
import type { UsageHistoryApp } from '~/server/usage-history/route';

const models = hc<ModelsApp>('/api');

const history = hc<UsageHistoryApp>('/api');

export const USAGE_KEY = ['usage'] as const;

const HISTORY_KEY = [...USAGE_KEY, 'history'] as const;

export const usageQuery = queryOptions({
  queryKey: USAGE_KEY,
  queryFn: ({ signal }) => call(models.usage.$get(undefined, { init: { signal } })),
  refetchInterval: (query) =>
    query.state.data?.some((item) => item.state === 'loading')
      ? USAGE_LOADING_POLL_MS
      : QUERY_TIMING.usage.every,
});

export const usageHistoryQuery = (range: UsageRange) =>
  queryOptions({
    queryKey: [...HISTORY_KEY, 'overview', range],
    queryFn: ({ signal }) =>
      call(history.usage.history.$get({ query: { range } }, { init: { signal } })),
    refetchInterval: QUERY_TIMING.usage.every,
    placeholderData: keepPreviousData,
  });

export const providerHistoryQuery = (provider: string, range: UsageRange) =>
  queryOptions({
    queryKey: [...HISTORY_KEY, 'provider', provider, range],
    queryFn: ({ signal }) =>
      call(
        history.usage.history[':provider'].$get(
          { param: { provider }, query: { range } },
          { init: { signal } },
        ),
      ),
    refetchInterval: QUERY_TIMING.usage.every,
    placeholderData: keepPreviousData,
  });

export const copilotCreditsQuery = (range: UsageRange) =>
  queryOptions({
    queryKey: [...HISTORY_KEY, 'copilot-credits', range],
    queryFn: ({ signal }) =>
      call(models.usage.copilot.credits.$get({ query: { range } }, { init: { signal } })),
    placeholderData: keepPreviousData,
  });

export const useRefreshUsage = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () => call(models.usage.refresh.$post()),
    onSuccess: (data) => {
      client.setQueryData(usageQuery.queryKey, data);
      void client.invalidateQueries({ queryKey: HISTORY_KEY });
    },
  });
};
