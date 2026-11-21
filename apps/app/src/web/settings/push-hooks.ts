import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApnsKey, PushSettingsView } from '@visor/shared/push';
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

// Each answers with the settings as they are now, which say only whether a key is saved.
const useApnsKeyChange = <T>(change: (input: T) => Promise<PushSettingsView>, failed: string) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: change,
    onSuccess: (view) => client.setQueryData(PUSH_KEY, view),
    onError: (error) => toast.error(failed, { error }),
  });
};

/** Saves the APNs signing key the iPhone app's notifications are sent with. */
export const useSaveApnsKey = () =>
  useApnsKeyChange(
    (json: ApnsKey) => call(api.push.apns.key.$post({ json })),
    "Couldn't save the push key",
  );

/** Removes the saved APNs signing key, which stops the iPhone app's notifications. */
export const useRemoveApnsKey = () =>
  useApnsKeyChange(() => call(api.push.apns.key.remove.$post({})), "Couldn't remove the push key");
