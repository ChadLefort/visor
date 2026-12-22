import type { FrameForecast } from '@visor/frame-shared/wire/frame';

type Hour = Pick<FrameForecast['hourly'][number], 'at' | 'precipitation'>;

type Day = Pick<FrameForecast['daily'][number], 'high' | 'low'>;

type Wind = Pick<NonNullable<FrameForecast['now']>, 'windSpeed' | 'windUnit' | 'windBearing'>;

const HOUR_MS = 3_600_000;

const RAIN_LIKELY = 50;

export const nextHours = <T extends Pick<Hour, 'at'>>(
  hourly: readonly T[],
  now: number,
  count = 12,
) => hourly.filter((hour) => Date.parse(hour.at) > now - HOUR_MS).slice(0, count);

export const rainHint = (
  hourly: readonly Hour[],
  now: number,
  hourText: (at: number) => string,
) => {
  const wet = nextHours(hourly, now, 24).find((hour) => (hour.precipitation ?? 0) >= RAIN_LIKELY);

  if (!wet) return undefined;

  const at = Date.parse(wet.at);

  return at <= now ? 'Rain likely now' : `Rain likely from ${hourText(at)}`;
};

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

const compass = (bearing: number) =>
  POINTS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8] ?? 'N';

export const windText = ({ windSpeed, windUnit, windBearing }: Wind) =>
  windSpeed === undefined
    ? undefined
    : [
        Math.round(windSpeed),
        windUnit,
        windBearing === undefined ? undefined : compass(windBearing),
      ]
        .filter((part) => part !== undefined && part !== '')
        .join(' ');

const UV_BANDS = [
  [2, 'low'],
  [5, 'moderate'],
  [7, 'high'],
  [10, 'very high'],
] as const;

export const uvText = (uv: number) => {
  const value = Math.round(uv);
  const band = UV_BANDS.find(([top]) => value <= top)?.[1] ?? 'extreme';

  return `${value}, ${band}`;
};

export const measureText = (value: number, unit: string | undefined) =>
  [String(Math.round(value * 100) / 100), unit].filter(Boolean).join(' ');

export const weekRange = (
  daily: readonly Day[],
  current: number | undefined,
): readonly [low: number, high: number] | undefined => {
  if (!daily.length) return undefined;

  const now = current === undefined ? [] : [current];

  return [
    Math.min(...daily.map((day) => day.low ?? day.high), ...now),
    Math.max(...daily.map((day) => day.high), ...now),
  ];
};

export const weekShare = (value: number, [low, high]: readonly [number, number]) =>
  high <= low ? 0.5 : Math.min(1, Math.max(0, (value - low) / (high - low)));

const at = (hour: number) => new Date(Date.UTC(2026, 10, 11, hour)).toISOString();

const hours = (from: number, chances: readonly (number | undefined)[]) =>
  chances.map((precipitation, index) =>
    precipitation === undefined
      ? { at: at(from + index) }
      : { at: at(from + index), precipitation },
  );

export const FRAME_RAIN_CASES: readonly {
  name: string;
  now: string;
  hours: readonly Hour[];
  likely?: string;
}[] = [
  {
    name: 'from the first hour at half or more',
    now: '2026-11-11T12:20:00.000Z',
    hours: hours(12, [10, 10, 5, 5, 0, undefined, 10, 20, 40, 60, 40, 20]),
    likely: at(21),
  },
  {
    name: 'now, in the hour under way',
    now: '2026-11-11T12:20:00.000Z',
    hours: hours(12, [80, 80, 0]),
    likely: 'now',
  },
  {
    name: 'not when no hour reaches half',
    now: '2026-11-11T12:20:00.000Z',
    hours: hours(12, [40, 40, 49]),
  },
  {
    name: 'not from an hour already over',
    now: '2026-11-11T12:20:00.000Z',
    hours: hours(10, [90, 0, 0]),
  },
  {
    name: 'not past the next day',
    now: '2026-11-11T00:20:00.000Z',
    hours: hours(1, [...Array.from({ length: 24 }, () => 0), 90]),
  },
];

export const FRAME_COMPASS_CASES: readonly (readonly [bearing: number, shows: string])[] = [
  [0, 'N'],
  [22.4, 'N'],
  [22.5, 'NE'],
  [100, 'E'],
  [112, 'E'],
  [135, 'SE'],
  [315, 'NW'],
  [350, 'N'],
  [359, 'N'],
  [-90, 'W'],
];

export const FRAME_WIND_CASES: readonly (Wind & { shows?: string })[] = [
  { windSpeed: 8.4, windUnit: 'mph', windBearing: 315, shows: '8 mph NW' },
  { windSpeed: 5, windUnit: 'km/h', shows: '5 km/h' },
  { windSpeed: 8.4, windUnit: '', windBearing: 180, shows: '8 S' },
  { windUnit: 'mph', windBearing: 315 },
];

export const FRAME_UV_CASES: readonly (readonly [uv: number, shows: string])[] = [
  [2, '2, low'],
  [2.5, '3, moderate'],
  [5.4, '5, moderate'],
  [6.4, '6, high'],
  [7, '7, high'],
  [9, '9, very high'],
  [11, '11, extreme'],
];

export const FRAME_MEASURE_CASES: readonly { value: number; unit?: string; shows: string }[] = [
  { value: 30.1, unit: 'inHg', shows: '30.1 inHg' },
  { value: 10, unit: 'mi', shows: '10 mi' },
  { value: 1013.256, unit: 'hPa', shows: '1013.26 hPa' },
  { value: 29.999, shows: '30' },
  { value: 0.5, unit: '', shows: '0.5' },
];

export const FRAME_WEEK_CASES: readonly {
  name: string;
  days: readonly Day[];
  current?: number;
  shows?: {
    range: readonly [number, number];
    rows: readonly (readonly [low: number, high: number])[];
    now?: number;
  };
}[] = [
  {
    name: 'from the lowest low to the highest high',
    days: [{ high: 50, low: 30 }, { high: 70, low: 40 }, { high: 60 }],
    shows: {
      range: [30, 70],
      rows: [
        [0, 0.5],
        [0.25, 1],
        [0.75, 0.75],
      ],
    },
  },
  {
    name: 'stretched down to a colder now',
    days: [{ high: 50, low: 30 }, { high: 70, low: 40 }, { high: 60 }],
    current: 20,
    shows: {
      range: [20, 70],
      rows: [
        [0.2, 0.6],
        [0.4, 1],
        [0.8, 0.8],
      ],
      now: 0,
    },
  },
  {
    name: 'stretched up to a warmer now',
    days: [{ high: 50, low: 30 }, { high: 70, low: 40 }, { high: 60 }],
    current: 80,
    shows: {
      range: [30, 80],
      rows: [
        [0, 0.4],
        [0.2, 0.8],
        [0.6, 0.6],
      ],
      now: 1,
    },
  },
  {
    name: 'a week with no spread sits in the middle',
    days: [{ high: 50 }],
    shows: { range: [50, 50], rows: [[0.5, 0.5]] },
  },
  { name: 'nothing without days', days: [], current: 48 },
];
