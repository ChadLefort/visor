import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MEMORY_SETTING_KEYS, MemorySwitchSchema } from '@visor/shared/agents/memory';
import type {
  MemoryEntryChange,
  MemoryKeep,
  MemoryOverview,
  MemoryReviewInput,
  MemorySwitch,
} from '@visor/shared/agents/memory';
import { ApiError, call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';

import type { MemoryApp } from '~/server/memory/route';
import { useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

import { turnFailure } from '../setting-changes';

const api = hc<MemoryApp>('/api');

const OVERVIEW_KEY = ['memory', 'overview'] as const;

export const useMemoryOverview = () =>
  useQuery({
    queryKey: OVERVIEW_KEY,
    meta: { settings: MEMORY_SETTING_KEYS },
    queryFn: ({ signal }) => call(api.memory.overview.$get(undefined, { init: { signal } })),
    refetchInterval: (query) => query.state.data?.review.recheckMs ?? false,
  });

const nameOf = (overview: MemoryOverview, id: string | undefined) =>
  id === undefined ? 'memory' : (overview.memories.find((memory) => memory.id === id)?.name ?? id);

const applySwitches = (
  overview: MemoryOverview,
  pending: readonly MemorySwitch[],
): MemoryOverview => {
  if (!pending.length) return overview;

  let enabled = overview.enabled;
  const switches = new Map<string, boolean>();

  for (const change of pending) {
    if (change.id === undefined) enabled = change.enabled;
    else switches.set(change.id, change.enabled);
  }

  return {
    ...overview,
    enabled,
    memories: switches.size
      ? overview.memories.map((memory) => {
          const next = switches.get(memory.id);

          return next === undefined ? memory : { ...memory, enabled: next };
        })
      : overview.memories,
  };
};

export const useMemorySwitches = (overview: MemoryOverview) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: ['memory', 'switch'],
    schema: MemorySwitchSchema,
    send: (change: MemorySwitch) => call(api.memory.switch.$post({ json: change })),
    confirm: async (client, _change, next: MemoryOverview) => {
      await client.cancelQueries({ queryKey: OVERVIEW_KEY });
      client.setQueryData(OVERVIEW_KEY, next);
    },
    failed: ({ id, enabled }) => turnFailure(enabled, nameOf(overview, id)),
    retry: true,
    refresh: (client) => client.invalidateQueries({ queryKey: OVERVIEW_KEY }),
  });

  return { overview: applySwitches(overview, pending), turn: push };
};

// The server finds an entry by its text, so one changed since this page read it can't be found.
const isStale = (error: unknown) => error instanceof ApiError && error.code === 'stale';

export const changeFailed = (failed: string) => (error: unknown) =>
  isStale(error) && error instanceof Error
    ? toast.error(error.message)
    : toast.error(failed, { error });

const useOverviewChange = <Input>(send: (input: Input) => Promise<MemoryOverview>) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: send,
    // A look already on its way may predate the change, so it's dropped first.
    onSuccess: async (overview) => {
      await client.cancelQueries({ queryKey: OVERVIEW_KEY });
      client.setQueryData(OVERVIEW_KEY, overview);
    },
    onError: (error) => {
      if (isStale(error)) void client.invalidateQueries({ queryKey: OVERVIEW_KEY });
    },
  });
};

export const useChangeEntry = () =>
  useOverviewChange((change: MemoryEntryChange) => call(api.memory.entry.$post({ json: change })));

export const useKeepEntry = () =>
  useOverviewChange((keep: MemoryKeep) => call(api.memory.keep.$post({ json: keep })));

export const useSaveReview = () =>
  useOverviewChange((review: MemoryReviewInput) => call(api.memory.review.$post({ json: review })));

export const useRunReview = () => useOverviewChange(() => call(api.memory.review.run.$post()));
