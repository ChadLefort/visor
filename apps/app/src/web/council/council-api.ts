import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { ApplyCouncil, Council, EditCouncil } from '@visor/shared/agents/council';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { ApiError, call } from '@visor/ui/api';

import { conversation, conversations, keyed } from '~/web/data/conversations';
import { snapshotKey } from '~/web/data/query-keys';

export const COUNCILS_KEY = ['councils'] as const;

export const councilsOptions = (key?: string, project?: string) =>
  queryOptions({
    queryKey: [...COUNCILS_KEY, key ?? null, project ?? null],
    queryFn: async ({ signal }) =>
      (
        await call(
          key
            ? conversation.councils.$get(keyed(key), { init: { signal } })
            : conversations.councils.$get({ query: { project } }, { init: { signal } }),
        )
      ).councils,
    staleTime: 60_000,
  });

export const allCouncilsOptions = () =>
  queryOptions({
    queryKey: [...COUNCILS_KEY, 'all'],
    queryFn: async ({ signal }) =>
      (await call(conversations.councils.$get({ query: { all: 'true' } }, { init: { signal } })))
        .councils,
    staleTime: 60_000,
  });

// Each answer is the conversation's councils as they stand, which the open conversation shows at
// once.
const useShowCouncil = (key: string) => {
  const client = useQueryClient();

  return (council: Council) =>
    client.setQueryData<ConversationSnapshot>(
      snapshotKey(key),
      (snapshot) => snapshot && { ...snapshot, council },
    );
};

export const useSaveCouncil = (key: string) =>
  useMutation({
    mutationFn: (edit: EditCouncil) =>
      call(conversation.council.$post({ ...keyed(key), json: edit })),
    onSuccess: useShowCouncil(key),
  });

export const isStale = (error: unknown) => error instanceof ApiError && error.code === 'stale';

export const useStartCouncil = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (edit: EditCouncil) =>
      call(conversation.council.start.$post({ ...keyed(key), json: edit })),
    onSuccess: useShowCouncil(key),
    onError: (error) => {
      if (isStale(error)) void client.invalidateQueries({ queryKey: snapshotKey(key) });
    },
  });
};

export const useDismissCouncil = (key: string) =>
  useMutation({
    mutationFn: (id: string) =>
      call(conversation.council.dismiss.$post({ ...keyed(key), json: { id } })),
    onSuccess: useShowCouncil(key),
  });

export const useStopCouncil = (key: string) =>
  useMutation({
    mutationFn: (run: string) =>
      call(conversation.council.runs[':run'].stop.$post({ param: { key, run } })),
    onSuccess: useShowCouncil(key),
  });

export const useApplyCouncil = (key: string) =>
  useMutation({
    mutationFn: ({ run, pick }: { run: string; pick: ApplyCouncil }) =>
      call(conversation.council.runs[':run'].apply.$post({ param: { key, run }, json: pick })),
    onSuccess: useShowCouncil(key),
  });
