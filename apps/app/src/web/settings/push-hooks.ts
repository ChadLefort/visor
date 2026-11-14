import { queryOptions, useQuery } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { PushApp } from '@/server/push/route';

const api = hc<PushApp>('/api');

const PUSH_KEY = ['push'] as const;

export const pushOptions = queryOptions({
  queryKey: PUSH_KEY,
  queryFn: ({ signal }) => call(api.push.$get(undefined, { init: { signal } })),
});

export const usePush = () => useQuery(pushOptions);
