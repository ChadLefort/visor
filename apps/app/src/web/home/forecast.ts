import { useQuery } from '@tanstack/react-query';
import { HOME_WEATHER_TTL_MS } from '@visor/shared/integrations/home-assistant';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { HomeAssistantApp } from '~/server/home-assistant/route';

const api = hc<HomeAssistantApp>('/api');

export const HOME_FORECAST_KEY = ['home-forecast'] as const;

export const useForecast = (connected: boolean) =>
  useQuery({
    queryKey: HOME_FORECAST_KEY,
    queryFn: ({ signal }) =>
      call(api['home-assistant'].forecast.$get(undefined, { init: { signal } })),
    select: (data) => data.forecast,
    enabled: connected,
    staleTime: HOME_WEATHER_TTL_MS,
  });
