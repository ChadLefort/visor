import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { VmsApp } from '~/server/vms/route';
import { useInstalledTools } from '~/web/data/installed-tools';

const vms = hc<VmsApp>('/api').vms;

const VMS_KEY = ['vms'] as const;

export const useVms = (enabled: boolean) =>
  useQuery({
    queryKey: VMS_KEY,
    queryFn: ({ signal }) => call(vms.$get(undefined, { init: { signal } })),
    enabled,
  });

export const useVmsHolding = (folder: string | undefined) => {
  const installed = useInstalledTools()?.vm === true;
  const list = useVms(installed && folder !== undefined);

  return {
    installed,
    vms: (list.data ?? []).filter(
      (vm) => folder !== undefined && !vm.clone && vmHolds(vm.folder, folder),
    ),
  };
};

export const useCreateProjectVm = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (project: string) => call(vms.project.$post({ json: { project } })),
    onSuccess: () => client.invalidateQueries({ queryKey: VMS_KEY }),
  });
};

export const useCreateVm = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (name: string) => call(vms.$post({ json: { name } })),
    onSuccess: () => client.invalidateQueries({ queryKey: VMS_KEY }),
  });
};
