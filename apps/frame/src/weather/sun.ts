import type { FrameForecast } from '@visor/frame-shared/wire/frame';

import { timeWithPeriod } from './forecast';

export const sunLines = (forecast: Pick<FrameForecast, 'sunrise' | 'sunset'>) =>
  [
    forecast.sunrise && `Sunrise ${timeWithPeriod(new Date(forecast.sunrise))}`,
    forecast.sunset && `Sunset ${timeWithPeriod(new Date(forecast.sunset))}`,
  ].filter((line): line is string => Boolean(line));
