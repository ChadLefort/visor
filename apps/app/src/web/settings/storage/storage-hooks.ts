import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StorageRemoval } from '@visor/shared/profile/storage';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { StorageApp } from '~/server/storage/route';
import { refreshDashboard } from '~/web/data/update-dashboard';

const api = hc<StorageApp>('/api');

const STORAGE_KEY = ['storage'] as const;

const storageOptions = queryOptions({
  queryKey: STORAGE_KEY,
  queryFn: ({ signal }) => call(api.storage.$get(undefined, { init: { signal } })),
  retry: false,
  staleTime: 0,
});

export const useStorage = () => useQuery(storageOptions);

export const useEmptyPart = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: ({ part, keys }: { part: StorageRemoval; keys: string[] }) =>
      call(api.storage[':part'].remove.$post({ param: { part }, json: { keys } })),
    onSuccess: ({ view }) => client.setQueryData(STORAGE_KEY, view),
    onSettled: () => refreshDashboard(client, { streamed: true }),
  });
};
