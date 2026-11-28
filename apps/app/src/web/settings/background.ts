import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { BackgroundApp } from '~/server/local-backend/background-route';

const api = hc<BackgroundApp>('/api');

const BACKGROUND_KEY = ['background'] as const;

const backgroundOptions = queryOptions({
  queryKey: BACKGROUND_KEY,
  queryFn: ({ signal }) => call(api.background.$get(undefined, { init: { signal } })),
});

/** Whether this Mac's backend starts at login; Settings and setup both offer it. */
export const useBackground = () => useQuery(backgroundOptions);

export const useSetBackground = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (enabled: boolean) => call(api.background.$post({ json: { enabled } })),
    onSuccess: (status) => client.setQueryData(BACKGROUND_KEY, status),
  });
};

/** Whether the Mac app starts its backend from the last launch's environment. */
export const useSetKeepEnvironment = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (keep: boolean) => call(api.background.environment.$post({ json: { keep } })),
    onSuccess: (status) => client.setQueryData(BACKGROUND_KEY, status),
  });
};
