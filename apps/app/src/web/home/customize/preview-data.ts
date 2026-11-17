import { QueryClient, useQueryClient } from '@tanstack/react-query';
import type { FrameForecast } from '@visor/shared/frame';
import type { ServersOverview } from '@visor/shared/integrations/beszel';
import type { HomeWeather } from '@visor/shared/integrations/home-assistant';
import { useState } from 'react';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const GB = 1024 ** 3;

// A server a sample card shows until Beszel answers.
const SAMPLE_SERVERS = (now: number): ServersOverview => ({
  connected: true,
  range: '1h',
  systems: [
    {
      id: 'sample',
      name: 'Server',
      status: 'up',
      cpu: 12,
      memoryPercent: 41,
      memory: { used: 6.5 * GB, total: 16 * GB },
      diskPercent: 63,
      disk: { used: 315 * GB, total: 500 * GB },
      network: { recv: 1_400_000, sent: 380_000 },
      temperature: 48,
      containers: 14,
      os: 'Linux',
      updatedAt: new Date(now).toISOString(),
      spark: [],
    },
  ],
  containers: ['photos', 'media', 'dns', 'proxy', 'metrics'].map((name, index) => ({
    name,
    system: 'Server',
    cpu: 32 - index * 6,
    memory: (6 - index) * 200 * 1024 ** 2,
    recv: 1000,
    sent: 1000,
  })),
});

const SAMPLE_WEATHER: HomeWeather = { temperature: 55, unit: '°F', condition: 'partlycloudy' };

const SAMPLE_FORECAST = (now: number): FrameForecast => ({
  now: { ...SAMPLE_WEATHER, apparent: 53, humidity: 54, windSpeed: 9, windUnit: 'mph', uv: 3 },
  hourly: Array.from({ length: 12 }, (_, index) => ({
    at: new Date(Math.floor(now / HOUR + index + 1) * HOUR).toISOString(),
    temperature: 55 - index,
    condition: index < 5 ? 'partlycloudy' : 'cloudy',
    precipitation: index * 5,
  })),
  daily: Array.from({ length: 7 }, (_, index) => ({
    date: new Date(now + index * DAY).toISOString().slice(0, 10),
    high: 60 + (index % 3),
    low: 45 + (index % 2),
    condition: index % 3 ? 'sunny' : 'partlycloudy',
    precipitation: (index % 4) * 10,
  })),
});

// The answers the cards' queries hold, as each endpoint sends them.
const samples = (now: number) =>
  [
    [['servers', 'overview', '1h'], SAMPLE_SERVERS(now)],
    [['home-weather'], { weather: SAMPLE_WEATHER }],
    [['home-forecast'], { forecast: SAMPLE_FORECAST(now) }],
  ] as const;

// What the app has read so far, and samples where it hasn't. A sample counts as stale, so a card
// asking for it reads the real one, and keeps the sample only when that can't be read.
const previewClient = (app: QueryClient) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  for (const { queryKey, state } of app.getQueryCache().getAll())
    if (state.data !== undefined)
      client.setQueryData(queryKey, state.data, { updatedAt: state.dataUpdatedAt });

  for (const [key, data] of samples(Date.now()))
    if (client.getQueryData(key) === undefined) client.setQueryData(key, data, { updatedAt: 0 });

  return client;
};

/**
 * The preview's own query cache, so its sample readings never reach Home's: the owner's server and
 * weather where the app has them, and a sample server and forecast where it doesn't yet.
 */
export const usePreviewClient = () => {
  const app = useQueryClient();
  const [client] = useState(() => previewClient(app));

  return client;
};
