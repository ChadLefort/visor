import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import type { Split, SplitLine } from '@visor/shared/orchestration';
import { call } from '@visor/ui/api';

import { conversation, keyed } from '@/web/data/conversations';
import { snapshotKey } from '@/web/data/query-keys';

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

/** Starts the lines waiting for Start, each a conversation of its own. */
export const useStartSplit = (key: string) =>
  useMutation({
    retry: false,
    mutationFn: () => call(conversation.split.start.$post(keyed(key))),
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
