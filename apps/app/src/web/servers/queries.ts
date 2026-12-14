import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { BESZEL_POLL_MS } from '@visor/shared/integrations/beszel';
import type { ServerRange } from '@visor/shared/integrations/beszel';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { BeszelApp } from '~/server/beszel/route';

const api = hc<BeszelApp>('/api');

export const SERVERS_KEY = ['servers'] as const;

// Visor reads Beszel once a minute, so the page asks no more often; a new range keeps the last
// one's cards until its own answer comes.
export const serversOptions = (range: ServerRange) =>
  queryOptions({
    queryKey: [...SERVERS_KEY, 'overview', range],
    queryFn: ({ signal }) => call(api.servers.$get({ query: { range } }, { init: { signal } })),
    refetchInterval: BESZEL_POLL_MS,
    placeholderData: keepPreviousData,
  });

export const containersOptions = () =>
  queryOptions({
    queryKey: [...SERVERS_KEY, 'containers'],
    queryFn: ({ signal }) => call(api.servers.containers.$get({}, { init: { signal } })),
    refetchInterval: BESZEL_POLL_MS,
    placeholderData: keepPreviousData,
  });

export const serverOptions = (id: string, range: ServerRange) =>
  queryOptions({
    queryKey: [...SERVERS_KEY, 'system', id, range],
    queryFn: ({ signal }) =>
      call(api.servers[':id'].$get({ param: { id }, query: { range } }, { init: { signal } })),
    refetchInterval: BESZEL_POLL_MS,
    placeholderData: keepPreviousData,
  });

export const containerDetailOptions = (id: string, containerId: string, range: ServerRange) =>
  queryOptions({
    queryKey: [...SERVERS_KEY, 'container', id, containerId, range],
    queryFn: ({ signal }) =>
      call(
        api.servers[':id'].containers[':containerId'].$get(
          { param: { id, containerId }, query: { range } },
          { init: { signal } },
        ),
      ),
    refetchInterval: BESZEL_POLL_MS,
    placeholderData: keepPreviousData,
  });

export const containerLogsOptions = (id: string, containerId: string) =>
  queryOptions({
    queryKey: [...SERVERS_KEY, 'container-logs', id, containerId],
    queryFn: ({ signal }) =>
      call(
        api.servers[':id'].containers[':containerId'].logs.$get(
          { param: { id, containerId } },
          { init: { signal } },
        ),
      ),
    staleTime: 10_000,
  });

export const containerInfoOptions = (id: string, containerId: string) =>
  queryOptions({
    queryKey: [...SERVERS_KEY, 'container-info', id, containerId],
    queryFn: ({ signal }) =>
      call(
        api.servers[':id'].containers[':containerId'].info.$get(
          { param: { id, containerId } },
          { init: { signal } },
        ),
      ),
    staleTime: 60_000,
  });
