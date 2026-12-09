import { useQuery } from '@tanstack/react-query';
import { frameCondition } from '@visor/shared/frame/frame-conditions';
import type { FrameWeatherGlyphName } from '@visor/shared/frame/frame-weather-glyphs';
import { HOME_WEATHER_TTL_MS, weatherWords } from '@visor/shared/integrations/home-assistant';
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

const ICONS: Record<FrameWeatherGlyphName, LucideIcon> = {
  sun: Sun,
  moon: Moon,
  cloud: Cloud,
  'cloud-sun': CloudSun,
  'cloud-rain': CloudRain,
  'cloud-rain-wind': CloudRainWind,
  'cloud-lightning': CloudLightning,
  'cloud-snow': CloudSnow,
  'cloud-hail': CloudHail,
  'cloud-fog': CloudFog,
  wind: Wind,
  'triangle-alert': TriangleAlert,
};

export const degrees = (value: number) => `${Math.round(value)}°`;

export const weatherCondition = (condition: string) => ({
  icon: ICONS[frameCondition(condition).icon],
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
