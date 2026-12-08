import { useQuery } from '@tanstack/react-query';
import {
  HOME_WEATHER_TTL_MS,
  isWeatherCondition,
  weatherWords,
} from '@visor/shared/integrations/home-assistant';
import type { WeatherCondition } from '@visor/shared/integrations/home-assistant';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import {
  Cloud,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
  TriangleAlert,
  Wind,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import type { HomeAssistantApp } from '~/server/home-assistant/route';

const api = hc<HomeAssistantApp>('/api');

const ICONS: Record<WeatherCondition, LucideIcon> = {
  sunny: Sun,
  'clear-night': Moon,
  partlycloudy: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  hail: CloudHail,
  lightning: CloudLightning,
  'lightning-rainy': CloudLightning,
  pouring: CloudRainWind,
  rainy: CloudRain,
  snowy: CloudSnow,
  'snowy-rainy': CloudSnow,
  windy: Wind,
  'windy-variant': Wind,
  exceptional: TriangleAlert,
};

export const degrees = (value: number) => `${Math.round(value)}°`;

export const weatherCondition = (condition: string) => ({
  icon: isWeatherCondition(condition) ? ICONS[condition] : Cloud,
  words: weatherWords(condition),
});

export const HOME_WEATHER_KEY = ['home-weather'] as const;

/** The server reads Home Assistant at most every ten minutes, so Home asks no more often. */
export const useHomeWeather = (connected: boolean) =>
  useQuery({
    queryKey: HOME_WEATHER_KEY,
    queryFn: ({ signal }) =>
      call(api['home-assistant'].weather.$get(undefined, { init: { signal } })),
    select: (data) => data.weather,
    enabled: connected,
    staleTime: HOME_WEATHER_TTL_MS,
  });
