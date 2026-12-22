import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { vmsHolding } from '@visor/shared/vms/runs-in';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';

import type { VmsApp } from '~/server/vms/route';
import { useInstalledTools } from '~/web/data/installed-tools';

const vms = hc<VmsApp>('/api').vms;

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

const DOING_POLL_MS = 1000;

export const useVmDoing = (setupKey: string) =>
  useQuery({
    queryKey: [...VMS_KEY, 'doing'],
    queryFn: ({ signal }) => call(vms.doing.$get(undefined, { init: { signal } })),
    select: (doing) => doing[setupKey],
    refetchInterval: DOING_POLL_MS,
    staleTime: 0,
  });

export const useStartVm = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (folder: string) =>
      call(vms[':action'].$post({ param: { action: 'start' }, json: { folder } })),
    onError: (error) => toast.error("Couldn't start the VM", { error }),
    onSettled: () => client.invalidateQueries({ queryKey: VMS_KEY }),
  });
};

export const useCreateVm = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (name: string) => call(vms.$post({ json: { name } })),
    onSuccess: () => client.invalidateQueries({ queryKey: VMS_KEY }),
  });
};
