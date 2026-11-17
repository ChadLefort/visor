import type { FrameWeatherNow } from '@visor/shared/frame';
import type { FC } from 'react';

import { useForecast } from './forecast';

const degrees = (value: number) => `${Math.round(value)}°`;

const readingsOf = (now: FrameWeatherNow) =>
  [
    now.apparent !== undefined && (['Feels like', degrees(now.apparent)] as const),
    now.humidity !== undefined && (['Humidity', `${Math.round(now.humidity)}%`] as const),
    now.windSpeed !== undefined &&
      (['Wind', `${Math.round(now.windSpeed)} ${now.windUnit ?? ''}`.trim()] as const),
    now.uv !== undefined && (['UV', String(Math.round(now.uv))] as const),
  ].filter((reading) => reading !== false);

/** What a full weather card reads under the temperature, two to each of `lines`. */
export const WeatherReadings: FC<{ lines: number }> = ({ lines }) => {
  const now = useForecast(true).data?.now;
  const readings = now ? readingsOf(now).slice(0, Math.max(0, lines) * 2) : [];

  if (!readings.length) return null;

  return (
    <dl className="home-weather-readings">
      {readings.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
};
