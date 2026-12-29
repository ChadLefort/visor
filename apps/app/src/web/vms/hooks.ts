import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { NewChatPlace } from '@visor/shared/chats/chats';
import { pickedRunsIn } from '@visor/shared/vms/runs-in';
import type { RunsIn } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';
import { useState } from 'react';

import type { VmsApp } from '~/server/vms/route';
import { conversation, conversations, keyed } from '~/web/data/conversations';
import { useInstalledTools } from '~/web/data/installed-tools';
import { refreshDashboard } from '~/web/data/update-dashboard';

export const vms = hc<VmsApp>('/api').vms;

export const VMS_KEY = ['vms'] as const;

const useVms = (enabled: boolean) =>
  useQuery({
    queryKey: VMS_KEY,
    queryFn: ({ signal }) => call(vms.$get(undefined, { init: { signal } })),
    enabled,
  });

export const useKnownVms = () => {
  const installed = useInstalledTools()?.vm === true;
  const list = useVms(installed);

  return installed ? list.data : undefined;
};

export const runsInOptions = (place: NewChatPlace) =>
  queryOptions({
    queryKey: [...VMS_KEY, 'runs-in', place],
    queryFn: ({ signal }) =>
      call(conversations.chats['runs-in'].$get({ query: place }, { init: { signal } })),
  });

const HERE: RunsIn = { vm: null, choices: [] };

export const usePickedRunsIn = (place: NewChatPlace) => {
  const client = useQueryClient();
  const [picked, pick] = useState<string | null>();

  const asks = place.folder !== undefined || place.ticket !== undefined;

  const { data, isPlaceholderData } = useQuery({
    ...runsInOptions(place),
    enabled: asks,
    placeholderData: asks ? keepPreviousData : undefined,
  });

  const vm = pickedRunsIn(data ?? HERE, picked);
  const settled = data && !isPlaceholderData ? data : undefined;
  const request = picked === undefined || settled ? picked && vm : picked;

  return {
    known: settled,
    isUnknown: asks && !settled,
    read: () => client.query({ ...runsInOptions(place), retry: false }).catch(() => undefined),
    choices: data?.choices ?? [],
    vm,
    picked,
    pick,
    request: asks ? request : undefined,
  };
};

export const useStartAgain = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: () => call(conversation['start-again'].$post(keyed(key))),
    onError: (error) => toast.error(VM_WORDS.startFailed, { error }),
    onSettled: () => client.invalidateQueries({ queryKey: VMS_KEY }),
  });
};

export const useDeleteVm = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (folder: string) =>
      call(vms[':action'].$post({ param: { action: 'remove' }, json: { folder } })),
    onSuccess: () =>
      Promise.all([refreshDashboard(client), client.invalidateQueries({ queryKey: VMS_KEY })]),
  });
};
