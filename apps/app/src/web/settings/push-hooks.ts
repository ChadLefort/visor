import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PushSettingsView } from '@visor/shared/notifications/push';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';

import type { PushApp } from '~/server/push/route';

const api = hc<PushApp>('/api');

export const PUSH_KEY = ['push'] as const;

export const pushOptions = queryOptions({
  queryKey: PUSH_KEY,
  queryFn: ({ signal }) => call(api.push.$get(undefined, { init: { signal } })),
});

export const usePush = () => useQuery(pushOptions);

export const useSetApnsEnabled = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (enabled: boolean): Promise<PushSettingsView> =>
      call(api.push.apns.enabled.$post({ json: { enabled } })),
    onSuccess: (view) => client.setQueryData(PUSH_KEY, view),
    onError: (error, enabled) =>
      toast.error(`Couldn't turn ${enabled ? 'on' : 'off'} iPhone notifications`, { error }),
  });
};

export const useRemovePushDevice = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (id: string): Promise<PushSettingsView> =>
      call(api.push.devices.remove.$post({ json: { id } })),
    onSuccess: (view) => client.setQueryData(PUSH_KEY, view),
    onError: (error) => toast.error("Couldn't remove the device", { error }),
  });
};
