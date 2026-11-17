import { useQuery } from '@tanstack/react-query';
import { HOME_WEATHER_TTL_MS } from '@visor/shared/integrations/home-assistant';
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
  type LucideIcon,
  Moon,
  Sun,
  TriangleAlert,
  Wind,
} from 'lucide-react';

import type { HomeAssistantApp } from '@/server/home-assistant/route';

const api = hc<HomeAssistantApp>('/api');

// Home Assistant's weather conditions, in words for "62° and partly cloudy".
const CONDITIONS: Record<string, { icon: LucideIcon; words: string }> = {
  sunny: { icon: Sun, words: 'sunny' },
  'clear-night': { icon: Moon, words: 'clear' },
  partlycloudy: { icon: CloudSun, words: 'partly cloudy' },
  cloudy: { icon: Cloud, words: 'cloudy' },
  fog: { icon: CloudFog, words: 'foggy' },
  hail: { icon: CloudHail, words: 'hail' },
  lightning: { icon: CloudLightning, words: 'stormy' },
  'lightning-rainy': { icon: CloudLightning, words: 'stormy' },
  pouring: { icon: CloudRainWind, words: 'pouring' },
  rainy: { icon: CloudRain, words: 'rainy' },
  snowy: { icon: CloudSnow, words: 'snowy' },
  'snowy-rainy': { icon: CloudSnow, words: 'sleet' },
  windy: { icon: Wind, words: 'windy' },
  'windy-variant': { icon: Wind, words: 'windy' },
  exceptional: { icon: TriangleAlert, words: 'unusual weather' },
};

/** A temperature as Home shows it, whole degrees in Home Assistant's unit. */
export const degrees = (value: number) => `${Math.round(value)}°`;

export const weatherCondition = (condition: string) =>
  CONDITIONS[condition] ?? { icon: Cloud, words: condition.replaceAll('-', ' ') };

/** The server reads Home Assistant at most every ten minutes, so Home asks no more often. */
export const useHomeWeather = (connected: boolean) =>
  useQuery({
    queryKey: ['home-weather'],
    queryFn: ({ signal }) =>
      call(api['home-assistant'].weather.$get(undefined, { init: { signal } })),
    select: (data) => data.weather,
    enabled: connected,
    staleTime: HOME_WEATHER_TTL_MS,
  });
