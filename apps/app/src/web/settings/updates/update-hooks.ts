import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { UPDATE_EVERY_MS, UPDATE_WORDS } from '@visor/shared/build/new-release';
import type { NewRelease, Updates } from '@visor/shared/build/new-release';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';
import { useState } from 'react';

import type { UpdateApp } from '~/server/new-release/route';

import { UPDATES_KEY } from '../instances/link-keys';
import { awaitOutcome } from './awaited-outcome';

const updates = hc<UpdateApp>('/api').updates;

const updatesOptions = queryOptions({
  queryKey: UPDATES_KEY,
  queryFn: ({ signal }) => call(updates.$get(undefined, { init: { signal } })),
  refetchInterval: ({ state }) =>
    state.data?.running ? UPDATE_EVERY_MS.running : UPDATE_EVERY_MS.idle,
  retry: false,
});

export const useUpdates = (enabled = true) => useQuery({ ...updatesOptions, enabled });

// oxlint-disable-next-line visor/comments -- TanStack Query hands a disabled query what other queries of its key read
/** The run someone started, from any page of the app. It asks the server only while one goes on, or `awaited`. */
export const useRunningUpdate = (awaited: boolean) =>
  useQuery({ ...updatesOptions, enabled: ({ state }) => awaited || state.data?.running === true });

export const useWatchedUpdate = (updates: Updates | undefined) => {
  const [watched, setWatched] = useState(false);

  if (updates?.running && !watched) setWatched(true);

  return watched;
};

export const useStartUpdate = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: () => call(updates.$post()),
    onSuccess: (view) => {
      awaitOutcome();
      client.setQueryData(updatesOptions.queryKey, view);
    },
    onError: (error) => toast.error(UPDATE_WORDS.failed, { error }),
  });
};

export const useTakeUpdate = () => {
  const { mutate } = useStartUpdate();
  const navigate = useNavigate();

  return (update: NonNullable<NewRelease['update']>) => {
    mutate();
    void navigate({
      to: '/settings/$section',
      params: { section: update === 'all' ? 'instances' : 'advanced' },
      ...(update === 'all' ? { hash: 'linked' } : {}),
    });
  };
};
