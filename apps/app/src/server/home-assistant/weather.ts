import { HOME_WEATHER_TTL_MS, HomeWeatherSchema } from '@visor/shared/integrations/home-assistant';
import type { HomeWeather } from '@visor/shared/integrations/home-assistant';

import { memoPromise } from '~/server/cache/promises';

import type { HomeAssistantClient } from './client';

// A home that's away, or has no weather entity, has nothing to say, and says so for a while too.
const readWeather = async (client: HomeAssistantClient): Promise<HomeWeather | null> => {
  if (!(await client.configured())) return null;

  const states = await client.states().catch(() => []);
  const entity = states.find((state) => state.entity_id.startsWith('weather.'));

  const reading = HomeWeatherSchema.safeParse({
    temperature: entity?.attributes.temperature,
    unit: entity?.attributes.temperature_unit,
    condition: entity?.state,
  });

  return reading.success ? reading.data : null;
};

export const createHomeWeather = (client: HomeAssistantClient) =>
  memoPromise(() => readWeather(client), { ttlMs: HOME_WEATHER_TTL_MS });
