import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { VmsApp } from '~/server/vms/route';

const vms = hc<VmsApp>('/api').vms;

const VMS_KEY = ['vms'] as const;

export const useVms = (enabled: boolean) =>
  useQuery({
    queryKey: VMS_KEY,
    queryFn: ({ signal }) => call(vms.$get(undefined, { init: { signal } })),
    enabled,
  });

export const useCreateVm = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (name: string) => call(vms.$post({ json: { name, network: 'allowlist' } })),
    onSuccess: () => client.invalidateQueries({ queryKey: VMS_KEY }),
  });
};
