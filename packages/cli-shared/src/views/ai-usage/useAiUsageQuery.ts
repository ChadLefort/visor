import { useQueries, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  getAiUsageProviders,
  signedInPiUsageFamilies,
} from '@visor/cli-shared/features/ai-usage/providers';
import { createProviderErrorResult } from '@visor/cli-shared/features/ai-usage/results';
import type { ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import type { AiUsageConfig } from '@visor/cli-shared/types/common';
import { useMemo } from 'react';

type ProviderProgress = Map<string, 'fetching' | 'done' | 'error'>;

type AiUsageQueryResult = UseQueryResult<ProviderResult, Error>;

const getProgressStatus = (query: AiUsageQueryResult) => {
  if (query.isPending || query.isFetching) return 'fetching';

  if (query.isError) return 'error';

  return 'done';
};

const getProviderResult = (
  provider: ReturnType<typeof getAiUsageProviders>[number],
  query: AiUsageQueryResult,
): ProviderResult | null => {
  if (query.data) return query.data;

  if (query.isError) return createProviderErrorResult(provider, query.error.message);

  return null;
};

export const useAiUsageQuery = (config: AiUsageConfig) => {
  const queryClient = useQueryClient();

  // Pi's providers with a credential, read once Pi's usage session has started.
  const signedIn = useQuery({
    queryKey: ['ai-usage', 'signed-in'],
    queryFn: () => signedInPiUsageFamilies(),
    staleTime: 60_000,
  });

  const families = signedIn.data;

  const providers = useMemo(() => getAiUsageProviders(config, families ?? []), [config, families]);

  const queries = useQueries({
    queries: providers.map((provider) => ({
      queryKey: ['ai-usage', provider.id],
      queryFn: provider.fetch,
      staleTime: 60_000,
      gcTime: 300_000,
    })),
  });

  const progress = providers.reduce<ProviderProgress>((map, provider, index) => {
    map.set(provider.id, getProgressStatus(queries[index]));

    return map;
  }, new Map());

  const results = providers.flatMap((provider, index) => {
    const result = getProviderResult(provider, queries[index]);

    return result ? [result] : [];
  });

  // When each provider last answered, for the time beside its name.
  const updatedAt = new Map(
    providers.map((provider, index) => [provider.id, queries[index]?.dataUpdatedAt ?? 0]),
  );

  return {
    providers,
    loading: signedIn.isPending || queries.some((query) => query.isPending || query.isFetching),
    progress,
    updatedAt,
    results,
    refresh: () => queryClient.refetchQueries({ queryKey: ['ai-usage'], type: 'active' }),
  };
};
