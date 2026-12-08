import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { CombineRuns, Split, SplitLine } from '@visor/shared/workflow/orchestration';
import { ApiError, call } from '@visor/ui/api';

import { conversation, keyed } from '~/web/data/conversations';
import { snapshotKey } from '~/web/data/query-keys';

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

export const useSaveSplit = (key: string) =>
  useMutation({
    retry: false,
    mutationFn: (lines: SplitLine[]) =>
      call(conversation.split.$post({ ...keyed(key), json: { lines } })),
    onSuccess: useShowSplit(key),
  });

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
      call(conversation.split.start.$post({ ...keyed(key), json: { lines } })),
    onSuccess: useShowSplit(key),
    onError: (error) => {
      if (isStale(error)) void client.invalidateQueries({ queryKey: snapshotKey(key) });
      // A part's instance may have stopped answering, or lost the repository, since the card asked.
      else void client.invalidateQueries({ queryKey: REPOSITORY_INSTANCES_KEY });
    },
  });
};

export const useMoveRun = (key: string) =>
  useMutation({
    retry: false,
    mutationFn: ({ run, instance }: { run: string; instance: string }) =>
      call(conversation.runs[':run'].move.$post({ param: { key, run }, json: { instance } })),
    onSuccess: useShowSplit(key),
  });

export const useStopRun = (key: string) =>
  useMutation({
    retry: false,
    mutationFn: (run: string) =>
      call(conversation.runs[':run'].stop.$post({ param: { key, run } })),
    onSuccess: useShowSplit(key),
  });

export const useCarryOnRun = (key: string) =>
  useMutation({
    mutationFn: ({ run, stage }: { run: string; stage: string }) =>
      call(conversation.runs[':run']['carry-on'].$post({ param: { key, run }, json: { stage } })),
    onSuccess: useShowSplit(key),
  });

export const useCombineRuns = (key: string) =>
  useMutation({
    mutationFn: (input: CombineRuns) =>
      call(conversation.split.combine.$post({ ...keyed(key), json: input })),
    onSuccess: useShowSplit(key),
  });
