import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import {
  type CombineRuns,
  type Split,
  type SplitLine,
  SplitSchema,
} from '@visor/shared/orchestration';
import { ApiError, call, post, ticketPath } from '@visor/ui/api';
import * as z from 'zod/mini';

import { conversation, keyed } from '@/web/data/conversations';
import { snapshotKey } from '@/web/data/query-keys';

import { REPOSITORY_INSTANCES_KEY } from './instances';

// Each answer is the split as it stands, none once nothing's left of it, which the open
// conversation shows at once.
const useShowSplit = (key: string) => {
  const client = useQueryClient();

  return ({ split }: { split?: Split }) =>
    client.setQueryData<ConversationSnapshot>(
      snapshotKey(key),
      (snapshot) => snapshot && { ...snapshot, split },
    );
};

/** Replaces the lines of a split that hasn't started. */
export const useSaveSplit = (key: string) =>
  useMutation({
    retry: false,
    mutationFn: (lines: SplitLine[]) =>
      call(conversation.split.$post({ ...keyed(key), json: { lines } })),
    onSuccess: useShowSplit(key),
  });

// What the split routes answer: the split as it stands after the change.
const StartedSchema = z.object({ split: z.optional(SplitSchema) });

/** Whether the server refused because the split changed since the card read it. */
const isStale = (error: unknown) => error instanceof ApiError && error.code === 'stale';

/**
 * Starts the lines the owner sees, each a conversation of its own. When the agent proposed again
 * meanwhile, the server refuses, and the card reads the split afresh.
 */
export const useStartSplit = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (lines: SplitLine[]) =>
      post(`${ticketPath(key)}/split/start`, StartedSchema, { lines }),
    onSuccess: useShowSplit(key),
    onError: (error) => {
      if (isStale(error)) void client.invalidateQueries({ queryKey: snapshotKey(key) });
      // A part's instance may have stopped answering, or lost the repository, since the card asked.
      else void client.invalidateQueries({ queryKey: REPOSITORY_INSTANCES_KEY });
    },
  });
};

/** Moves a run that works or waits to another instance, this one bringing a remote run home. */
export const useMoveRun = (key: string) =>
  useMutation({
    retry: false,
    mutationFn: ({ run, instance }: { run: string; instance: string }) =>
      post(`${ticketPath(key)}/runs/${encodeURIComponent(run)}/move`, StartedSchema, { instance }),
    onSuccess: useShowSplit(key),
  });

/** Stops one run of the split, by its conversation's key. */
export const useStopRun = (key: string) =>
  useMutation({
    retry: false,
    mutationFn: (run: string) =>
      call(conversation.runs[':run'].stop.$post({ param: { key, run } })),
    onSuccess: useShowSplit(key),
  });

/** Takes a chat's run that handed back further, until it hands back again after `stage`. */
export const useCarryOnRun = (key: string) =>
  useMutation({
    retry: false,
    mutationFn: ({ run, stage }: { run: string; stage: string }) =>
      post(`${ticketPath(key)}/runs/${encodeURIComponent(run)}/carry-on`, StartedSchema, {
        stage,
      }),
    onSuccess: useShowSplit(key),
  });

/** Starts one more run of a chat that stacks the picked runs' branches, stopping after `stopsAfter`. */
export const useCombineRuns = (key: string) =>
  useMutation({
    retry: false,
    mutationFn: (input: CombineRuns) =>
      post(`${ticketPath(key)}/split/combine`, StartedSchema, input),
    onSuccess: useShowSplit(key),
  });
