import type { FrameForecast } from '@visor/shared/frame/frame';

import { clock, fromKey, localDateKey, shortWeekday } from '../time/format';
import { degrees } from '../today/weather';
import type { IconName } from '../ui/Icon';

type Hour = FrameForecast['hourly'][number];

type Day = FrameForecast['daily'][number];

type Now = NonNullable<FrameForecast['now']>;

const HOUR_MS = 3_600_000;

const hourOnly = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });

export const hourText = (date: Date) => hourOnly.format(date);

export const timeWithPeriod = (date: Date) => clock.format(date);

const LIKELY = 50;

export const nextHours = (hourly: readonly Hour[], now: number, count = 12) =>
  hourly.filter((hour) => Date.parse(hour.at) > now - HOUR_MS).slice(0, count);

export const rainHint = (hourly: readonly Hour[], now: number) => {
  const wet = nextHours(hourly, now, 24).find((hour) => (hour.precipitation ?? 0) >= LIKELY);

  if (!wet) return undefined;

  return Date.parse(wet.at) <= now
    ? 'Rain likely now'
    : `Rain likely from ${hourText(new Date(wet.at))}`;
};

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export const compass = (bearing: number) =>
  POINTS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8] ?? 'N';

export const uvText = (uv: number) => {
  const value = Math.round(uv);

  const band =
    value <= 2
      ? 'low'
      : value <= 5
        ? 'moderate'
        : value <= 7
          ? 'high'
          : value <= 10
            ? 'very high'
            : 'extreme';

  return `${value}, ${band}`;
};

export const wet = (precipitation: number | undefined) => (precipitation ?? 0) >= 10;

export const dayText = (day: Day, now: Date) =>
  day.date === localDateKey(now) ? 'Today' : shortWeekday.format(fromKey(day.date));

export const weekBars = (daily: readonly Day[], current: number | undefined) => {
  const lows = daily.map((day) => day.low ?? day.high);
  const bottom = Math.min(...lows, ...(current === undefined ? [] : [current]));

  const top = Math.max(
    ...daily.map((day) => day.high),
    ...(current === undefined ? [] : [current]),
  );

  const span = top - bottom || 1;
  const at = (value: number) => ((value - bottom) / span) * 100;

  return {
    rows: daily.map((day, index) => {
      const low = lows[index] ?? day.high;

      return { left: at(low), width: Math.max(at(day.high) - at(low), 1) };
    }),
    now: current === undefined ? undefined : at(current),
  };
};

export const nowFoot = (forecast: FrameForecast) => {
  const now = forecast.now;
  const today = forecast.daily[0];
  const high = now?.high ?? today?.high;
  const low = now?.low ?? today?.low;

  const range = [
    high === undefined ? undefined : `H ${degrees(high)}`,
    low === undefined ? undefined : `L ${degrees(low)}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return [
    now?.apparent === undefined ? undefined : `Feels like ${degrees(now.apparent)}`,
    range,
  ].filter((part): part is string => Boolean(part));
};

const windText = (now: Now) =>
  now.windSpeed === undefined
    ? undefined
    : [
        Math.round(now.windSpeed),
        now.windUnit,
        now.windBearing === undefined ? undefined : compass(now.windBearing),
      ]
        .filter((part) => part !== undefined && part !== '')
        .join(' ');

const measureText = (value: number, unit: string | undefined) =>
  [String(Math.round(value * 100) / 100), unit].filter(Boolean).join(' ');

export const readings = (now: Now | undefined) => {
  if (!now) return [];

  const all: { icon: IconName; label: string; value: string | undefined }[] = [
    { icon: 'wind', label: 'Wind', value: windText(now) },
    {
      icon: 'droplets',
      label: 'Humidity',
      value: now.humidity === undefined ? undefined : `${Math.round(now.humidity)}%`,
    },
    {
      icon: 'sun',
      label: 'UV index',
      value: now.uv === undefined ? undefined : uvText(now.uv),
    },
    {
      icon: 'droplet',
      label: 'Dew point',
      value: now.dewPoint === undefined ? undefined : degrees(now.dewPoint),
    },
    {
      icon: 'gauge',
      label: 'Pressure',
      value: now.pressure === undefined ? undefined : measureText(now.pressure, now.pressureUnit),
    },
    {
      icon: 'eye',
      label: 'Visibility',
      value:
        now.visibility === undefined ? undefined : measureText(now.visibility, now.visibilityUnit),
    },
    {
      icon: 'cloud',
      label: 'Cloud cover',
      value: now.cloudCoverage === undefined ? undefined : `${Math.round(now.cloudCoverage)}%`,
    },
  ];

  return all.flatMap((reading) => (reading.value ? [{ ...reading, value: reading.value }] : []));
};
