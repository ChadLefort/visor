import { useQuery } from '@tanstack/react-query';
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { BotApp } from '~/server/bot/route';

const api = hc<BotApp>('/api');

export const BOT_KEY = ['bot'] as const;

export const useBotOverview = () =>
  useQuery({
    queryKey: BOT_KEY,
    queryFn: ({ signal }) => call(api.bot.$get(undefined, { init: { signal } })),
    refetchInterval: QUERY_TIMING.botOverview.every,
  });
