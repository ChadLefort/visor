import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type MemoryEntryChange,
  type MemoryKeep,
  type MemoryOverview,
  type MemoryReviewInput,
  type MemorySwitch,
  MemorySwitchSchema,
} from '@visor/shared/memory';
import { ApiError, call } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';
import { hc } from 'hono/client';

import type { MemoryApp } from '~/server/memory/route';
import { useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

import { turnFailure } from '../setting-changes';

const api = hc<MemoryApp>('/api');

const OVERVIEW_KEY = ['memory', 'overview'] as const;

/** How often a review that's checking entries is looked at again, so its outcome shows. */
const WHILE_REVIEWING = 3000;

export const useMemoryOverview = () =>
  useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: ({ signal }) => call(api.memory.overview.$get(undefined, { init: { signal } })),
    refetchInterval: (query) => (query.state.data?.review.running ? WHILE_REVIEWING : false),
  });

const nameOf = (overview: MemoryOverview, id: string | undefined) =>
  id === undefined ? 'memory' : (overview.memories.find((memory) => memory.id === id)?.name ?? id);

/** The switches for memory as a whole and for each memory, which save the moment they change. */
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

  // What's still on its way shows over what the server last said.
  const shown = pending.reduce<MemoryOverview>(
    (view, { id, enabled }) =>
      id === undefined
        ? { ...view, enabled }
        : {
            ...view,
            memories: view.memories.map((memory) =>
              memory.id === id ? { ...memory, enabled } : memory,
            ),
          },
    overview,
  );

  return { overview: shown, turn: push };
};

// The server finds an entry by its text, so one changed since this page read it can't be found.
const isStale = (error: unknown) => error instanceof ApiError && error.code === 'stale';

/** Raises a change's failure: a stale entry in the server's own words, anything else as `failed`. */
export const changeFailed = (failed: string) => (error: unknown) =>
  isStale(error) && error instanceof Error
    ? toast.error(error.message)
    : toast.error(failed, { error });

// Every change answers with the whole overview, which replaces what was read.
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
    // The page was behind, so it reads the memory again.
    onError: (error) => {
      if (isStale(error)) void client.invalidateQueries({ queryKey: OVERVIEW_KEY });
    },
  });
};

/** Adds, rewrites or removes one entry, named by its text as this page read it. */
export const useChangeEntry = () =>
  useOverviewChange((change: MemoryEntryChange) => call(api.memory.entry.$post({ json: change })));

export const useKeepEntry = () =>
  useOverviewChange((keep: MemoryKeep) => call(api.memory.keep.$post({ json: keep })));

export const useSaveReview = () =>
  useOverviewChange((review: MemoryReviewInput) => call(api.memory.review.$post({ json: review })));

export const useRunReview = () => useOverviewChange(() => call(api.memory.review.run.$post()));
