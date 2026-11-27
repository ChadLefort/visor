import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PushSettingsView } from '@visor/shared/push';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';
import { hc } from 'hono/client';

import type { PushApp } from '@/server/push/route';

const api = hc<PushApp>('/api');

const PUSH_KEY = ['push'] as const;

export const pushOptions = queryOptions({
  queryKey: PUSH_KEY,
  queryFn: ({ signal }) => call(api.push.$get(undefined, { init: { signal } })),
});

export const usePush = () => useQuery(pushOptions);

/** Turns iPhone notifications on or off through Visor's stateless Cloudflare Worker relay. */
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
