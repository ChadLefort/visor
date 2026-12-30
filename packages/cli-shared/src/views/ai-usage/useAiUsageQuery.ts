import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type { AiUsageConfig } from '@visor/cli-shared/features/ai-usage/config';
import type { AiUsageProviderDefinition } from '@visor/cli-shared/features/ai-usage/providers';
import { createProviderErrorResult } from '@visor/cli-shared/features/ai-usage/results';
import type { ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import { useMemo } from 'react';

const AI_USAGE_KEY = ['ai-usage'] as const;

type AiUsageQueryResult = UseQueryResult<ProviderResult>;

const getProviderResult = (
  provider: AiUsageProviderDefinition,
  query: AiUsageQueryResult,
): ProviderResult | null => {
  if (query.data) return query.data;

  if (query.isError) return createProviderErrorResult(provider, query.error.message);

  return null;
};

export const useAiUsageQuery = (config: AiUsageConfig) => {
  const { usage } = useApp();
  const queryClient = useQueryClient();

  const visor = useQuery({
    queryKey: [...AI_USAGE_KEY, 'visor'],
    queryFn: async () => (await usage.visor(config)) ?? null,
    staleTime: 60_000,
  });

  const own = visor.data === null;

  const signedIn = useQuery({
    queryKey: [...AI_USAGE_KEY, 'signed-in'],
    queryFn: usage.signedIn,
    staleTime: 60_000,
    enabled: own,
  });

  const families = signedIn.data;

  const providers = useMemo(
    () => (own ? usage.providers(config, families ?? []) : []),
    [own, usage, config, families],
  );

  const queries = useQueries({
    queries: providers.map((provider) => ({
      queryKey: [...AI_USAGE_KEY, provider.id],
      queryFn: provider.fetch,
      staleTime: 60_000,
      gcTime: 300_000,
    })),
  });

  const refreshing = new Set(
    providers.flatMap(({ id }, index) =>
      queries[index].isPending || queries[index].isFetching ? [id] : [],
    ),
  );

  const switchedOff = Object.values(config).every((on) => !on);

  if (visor.data) {
    return {
      switchedOff,
      providers: visor.data.map((result) => ({
        id: result.id,
        family: result.family,
        name: result.name,
        fetch: async () => result,
      })),
      loading: visor.isFetching,
      refreshing: new Set<string>(),
      results: visor.data,
      refresh: () => queryClient.refetchQueries({ queryKey: AI_USAGE_KEY, type: 'active' }),
    };
  }

  const results = providers.flatMap((provider, index) => {
    const result = getProviderResult(provider, queries[index]);

    return result ? [result] : [];
  });

  return {
    switchedOff,
    providers,
    loading: visor.isPending || signedIn.isPending || refreshing.size > 0,
    refreshing,
    results,
    refresh: () => queryClient.refetchQueries({ queryKey: AI_USAGE_KEY, type: 'active' }),
  };
};

export type AiUsageRead = ReturnType<typeof useAiUsageQuery>;

export const noUsageText = ({ loading, providers, switchedOff }: AiUsageRead) => {
  if (loading) return 'Reading usage...';

  return switchedOff && !providers.length
    ? 'Every provider is switched off in config.json.'
    : 'No provider is signed in.';
};
