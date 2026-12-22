import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { placeRequest } from '@visor/shared/chats/chat-place';
import { vmsHolding } from '@visor/shared/vms/runs-in';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';

import type { VmsApp } from '~/server/vms/route';
import { conversation, conversations, keyed } from '~/web/data/conversations';
import { useInstalledTools } from '~/web/data/installed-tools';
import { refreshDashboard } from '~/web/data/update-dashboard';

export const vms = hc<VmsApp>('/api').vms;

export const VMS_KEY = ['vms'] as const;

export const useVms = (enabled: boolean) =>
  useQuery({
    queryKey: VMS_KEY,
    queryFn: ({ signal }) => call(vms.$get(undefined, { init: { signal } })),
    enabled,
  });

export const useVmsHolding = (folder: string | undefined) => {
  const list = useVms(folder !== undefined);

  return { vms: vmsHolding(list.data ?? [], folder) };
};

export const useKnownVms = () => {
  const installed = useInstalledTools()?.vm === true;
  const list = useVms(installed);

  return installed ? list.data : undefined;
};

type NewChatPlace = ReturnType<typeof placeRequest>;

export const useRunsIn = (place: NewChatPlace, projectVm: string | undefined) =>
  useQuery({
    queryKey: [...VMS_KEY, 'runs-in', place, projectVm],
    queryFn: ({ signal }) =>
      call(conversations.chats['runs-in'].$get({ query: place }, { init: { signal } })),
    enabled: place.folder !== undefined,
    placeholderData: keepPreviousData,
  });

export const useStartAgain = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: () => call(conversation['start-again'].$post(keyed(key))),
    onError: (error) => toast.error("Couldn't start the VM", { error }),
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

export const useCreateVm = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (name: string) => call(vms.$post({ json: { name } })),
    onSuccess: () => client.invalidateQueries({ queryKey: VMS_KEY }),
  });
};
