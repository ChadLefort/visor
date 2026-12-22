const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

const round = (value: number) => Math.round(value * 10) / 10;

export const sensorScale = (values: readonly number[]) => {
  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  const pad = lowest === highest ? Math.max(Math.abs(lowest) * 0.04, 1) / 2 : 0;
  const low = lowest - pad;
  const high = highest + pad;
  const step = STEPS.find((each) => (high - low) / each <= 3) ?? STEPS.at(-1) ?? 1;
  const bottom = Math.floor(low / step) * step;
  const top = Math.ceil(high / step) * step;
  const lines = Math.round((top - bottom) / step) + 1;

  return {
    low: bottom,
    high: top,
    ticks: Array.from({ length: lines }, (_, index) => round(bottom + index * step)),
  };
};

export type SensorThresholdStop = { readonly at: number; readonly token: string };

export const FRAME_SENSOR_THRESHOLDS: Record<
  'temperatureF' | 'temperatureC' | 'humidity',
  readonly SensorThresholdStop[]
> = {
  temperatureF: [
    { at: 74, token: 'blue' },
    { at: 75, token: 'red' },
  ],
  temperatureC: [
    { at: 23.3, token: 'blue' },
    { at: 23.9, token: 'red' },
  ],
  humidity: [
    { at: 59, token: 'purple' },
    { at: 60, token: 'muted' },
  ],
};

export const sensorThresholds = (
  unit: string | undefined,
): readonly SensorThresholdStop[] | undefined => {
  if (unit === '°F') return FRAME_SENSOR_THRESHOLDS.temperatureF;

  if (unit === '°C') return FRAME_SENSOR_THRESHOLDS.temperatureC;

  if (unit === '%') return FRAME_SENSOR_THRESHOLDS.humidity;

  return undefined;
};

export const FRAME_SENSOR_SCALE_CASES: readonly {
  name: string;
  values: readonly number[];
  shows: { low: number; high: number; ticks: readonly number[] };
}[] = [
  {
    name: 'a day of temperatures, on whole twos',
    values: [68.5, 69, 70.4, 73.2, 70.3],
    shows: { low: 68, high: 74, ticks: [68, 70, 72, 74] },
  },
  {
    name: 'a flat reading, with a band around it',
    values: [50, 50],
    shows: { low: 49, high: 51, ticks: [49, 50, 51] },
  },
  {
    name: 'a flat zero',
    values: [0, 0],
    shows: { low: -0.5, high: 0.5, ticks: [-0.5, 0, 0.5] },
  },
  {
    name: 'a small swing, by tenths',
    values: [40.1, 40.3],
    shows: { low: 40.1, high: 40.3, ticks: [40.1, 40.2, 40.3] },
  },
  {
    name: 'below freezing',
    values: [-12.3, -3],
    shows: { low: -15, high: 0, ticks: [-15, -10, -5, 0] },
  },
  {
    name: 'past the largest step',
    values: [0, 20_000],
    shows: { low: 0, high: 20_000, ticks: [0, 5000, 10_000, 15_000, 20_000] },
  },
];
