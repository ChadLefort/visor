import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CombineRuns, Split, SplitLine } from '@visor/shared/workflow/orchestration';
import { call } from '@visor/ui/api';

import { conversation, keyed } from '~/web/data/conversations';
import { snapshotKey } from '~/web/data/query-keys';
import { isStale, showInSnapshot } from '~/web/data/snapshots';

import { REPOSITORY_INSTANCES_KEY } from './instances';

const useShowSplit = (key: string) => {
  const client = useQueryClient();

  return ({ split }: { split?: Split }) => showInSnapshot(client, key, { split });
};

export const useSaveSplit = (key: string) =>
  useMutation({
    retry: false,
    mutationFn: (lines: SplitLine[]) =>
      call(conversation.split.$post({ ...keyed(key), json: { lines } })),
    onSuccess: useShowSplit(key),
  });

export const useStartSplit = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (lines: SplitLine[]) =>
      call(conversation.split.start.$post({ ...keyed(key), json: { lines } })),
    onSuccess: useShowSplit(key),
    onError: (error) => {
      if (isStale(error)) void client.invalidateQueries({ queryKey: snapshotKey(key) });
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
