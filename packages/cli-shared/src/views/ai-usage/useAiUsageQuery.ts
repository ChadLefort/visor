import { useQueries, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  getAiUsageProviders,
  signedInPiUsageFamilies,
} from '@visor/cli-shared/features/ai-usage/providers';
import { createProviderErrorResult } from '@visor/cli-shared/features/ai-usage/results';
import type { ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import { readVisorUsage } from '@visor/cli-shared/features/ai-usage/visor-usage';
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

/** The accounts the TUI shows: the running Visor's, as its Usage page has them, or its own reads. */
export const useAiUsageQuery = (config: AiUsageConfig) => {
  const queryClient = useQueryClient();

  const visor = useQuery({
    queryKey: ['ai-usage', 'visor'],
    queryFn: async () => (await readVisorUsage(config)) ?? null,
    staleTime: 60_000,
  });

  // Without Visor, the TUI reads each account itself: Pi's providers with a credential, once Pi's
  // usage session has started, and Visor's own readers.
  const own = visor.data === null;

  const signedIn = useQuery({
    queryKey: ['ai-usage', 'signed-in'],
    queryFn: () => signedInPiUsageFamilies(),
    staleTime: 60_000,
    enabled: own,
  });

  const families = signedIn.data;

  const providers = useMemo(
    () => (own ? getAiUsageProviders(config, families ?? []) : []),
    [own, config, families],
  );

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

  if (visor.data)
    return {
      providers: visor.data.map((result) => ({
        id: result.id,
        family: result.family,
        name: result.name,
        fetch: async () => result,
      })),
      loading: visor.isFetching,
      progress: new Map(visor.data.map(({ id }) => [id, 'done'] as const)) as ProviderProgress,
      updatedAt: new Map(visor.data.map(({ id }) => [id, visor.dataUpdatedAt])),
      results: visor.data,
      refresh: () => queryClient.refetchQueries({ queryKey: ['ai-usage'], type: 'active' }),
    };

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
    loading:
      visor.isPending ||
      signedIn.isPending ||
      queries.some((query) => query.isPending || query.isFetching),
    progress,
    updatedAt,
    results,
    refresh: () => queryClient.refetchQueries({ queryKey: ['ai-usage'], type: 'active' }),
  };
};
