import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { CouncilDefinitionSchema, CouncilSchema } from '@visor/shared/agents/council';
import type { ApplyCouncil, Council, EditCouncil } from '@visor/shared/agents/council';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { ApiError, post, request, ticketPath } from '@visor/ui/api';
import * as z from 'zod/mini';

import { snapshotKey } from '~/web/data/query-keys';

const CouncilsSchema = z.object({ councils: z.array(CouncilDefinitionSchema) });

export const COUNCILS_KEY = ['councils'] as const;

const councilsPath = (key?: string, project?: string) =>
  key
    ? `${ticketPath(key)}/councils`
    : `/api/councils${project ? `?${new URLSearchParams({ project })}` : ''}`;

export const councilsOptions = (key?: string, project?: string) =>
  queryOptions({
    queryKey: [...COUNCILS_KEY, key ?? null, project ?? null],
    queryFn: async ({ signal }) =>
      (await request(councilsPath(key, project), CouncilsSchema, { signal })).councils,
    staleTime: 60_000,
  });

export const allCouncilsOptions = () =>
  queryOptions({
    queryKey: [...COUNCILS_KEY, 'all'],
    queryFn: async ({ signal }) =>
      (await request('/api/councils?all=true', CouncilsSchema, { signal })).councils,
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

const councilPath = (key: string, rest = '') => `${ticketPath(key)}/council${rest}`;

export const useSaveCouncil = (key: string) =>
  useMutation({
    mutationFn: (edit: EditCouncil) => post(councilPath(key), CouncilSchema, edit),
    onSuccess: useShowCouncil(key),
  });

export const isStale = (error: unknown) => error instanceof ApiError && error.code === 'stale';

export const useStartCouncil = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (edit: EditCouncil) => post(councilPath(key, '/start'), CouncilSchema, edit),
    onSuccess: useShowCouncil(key),
    onError: (error) => {
      if (isStale(error)) void client.invalidateQueries({ queryKey: snapshotKey(key) });
    },
  });
};

export const useDismissCouncil = (key: string) =>
  useMutation({
    mutationFn: (id: string) => post(councilPath(key, '/dismiss'), CouncilSchema, { id }),
    onSuccess: useShowCouncil(key),
  });

const runPath = (key: string, run: string, action: string) =>
  councilPath(key, `/runs/${encodeURIComponent(run)}/${action}`);

export const useStopCouncil = (key: string) =>
  useMutation({
    mutationFn: (run: string) => post(runPath(key, run, 'stop'), CouncilSchema),
    onSuccess: useShowCouncil(key),
  });

export const useApplyCouncil = (key: string) =>
  useMutation({
    mutationFn: ({ run, pick }: { run: string; pick: ApplyCouncil }) =>
      post(runPath(key, run, 'apply'), CouncilSchema, pick),
    onSuccess: useShowCouncil(key),
  });
