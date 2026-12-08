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

export const serverOptions = (id: string, range: ServerRange) =>
  queryOptions({
    queryKey: [...SERVERS_KEY, 'system', id, range],
    queryFn: ({ signal }) =>
      call(api.servers[':id'].$get({ param: { id }, query: { range } }, { init: { signal } })),
    refetchInterval: BESZEL_POLL_MS,
    placeholderData: keepPreviousData,
  });
