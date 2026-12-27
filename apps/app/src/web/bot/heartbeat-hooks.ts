import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { HeartbeatSettings, HeartbeatView } from '@visor/shared/crons/heartbeat';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { HeartbeatApp } from '~/server/heartbeat/route';

import { BOT_KEY } from './overview/overview-hooks';

const api = hc<HeartbeatApp>('/api');

const HEARTBEAT_KEY = ['heartbeat'] as const;

export const useHeartbeat = () =>
  useQuery({
    queryKey: HEARTBEAT_KEY,
    queryFn: ({ signal }) => call(api.heartbeat.$get(undefined, { init: { signal } })),
    refetchInterval: 15_000,
  });

const useSaved = () => {
  const client = useQueryClient();

  return (saved: HeartbeatView) => {
    client.setQueryData(HEARTBEAT_KEY, saved);
    void client.invalidateQueries({ queryKey: BOT_KEY });
  };
};

export const useSaveHeartbeat = () =>
  useMutation({
    mutationFn: (settings: HeartbeatSettings) =>
      call(api.heartbeat.$post({ json: { ...settings, model: settings.model ?? null } })),
    onSuccess: useSaved(),
  });

export const useCheckHeartbeat = () =>
  useMutation({
    mutationFn: () => call(api.heartbeat.check.$post()),
    onSuccess: useSaved(),
  });
