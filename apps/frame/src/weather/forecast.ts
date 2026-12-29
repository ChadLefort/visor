import { dayOf, frameFormats } from '@visor/frame-shared/devices/format';
import type { FrameForecast } from '@visor/frame-shared/wire/frame';

import { localDateKey } from '../time/format';
import { degrees } from '../today/weather';
import type { IconName } from '../ui/Icon';
import { measureText, uvText, weekRange, weekShare, windText } from './hours';

type Day = FrameForecast['daily'][number];

type Now = NonNullable<FrameForecast['now']>;

const hourOnly = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });

export const hourText = (date: Date) => hourOnly.format(date);

export const timeWithPeriod = (date: Date) => frameFormats().clock.format(date);

export const wet = (precipitation: number | undefined) => (precipitation ?? 0) >= 10;

export const dayText = (day: Day, now: Date) =>
  day.date === localDateKey(now) ? 'Today' : frameFormats().shortWeekday.format(dayOf(day.date));

export const weekBars = (daily: readonly Day[], current: number | undefined) => {
  const range = weekRange(daily, current);

  if (!range) return { rows: [], now: undefined };

  const at = (value: number) => weekShare(value, range) * 100;

  return {
    rows: daily.map((day) => {
      const low = day.low ?? day.high;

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
