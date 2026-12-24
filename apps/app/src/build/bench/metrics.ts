import * as z from 'zod/mini';

import { MachineStateSchema } from './conditions/machine-state';

// Version 2 pools server rounds and requires validated browser loads and demo settling.
export const CONTRACT_VERSION = 2;

export const GROUPS = {
  micro: ['micro: '],
  endpoints: ['endpoint: '],
  turn: ['turn: '],
  frame: ['frame: '],
  bundle: ['bundle: '],
  visor: ['visor: '],
  backend: ['backend: '],
  server: ['server: ', 'render: '],
  loads: ['load: '],
  shift: ['shift: '],
  stream: ['stream: '],
  idle: ['idle: '],
  ios: ['ios: '],
  mac: ['mac: '],
  lighthouse: ['lighthouse: '],
  interactions: ['interaction: '],
} as const;

export type Group = keyof typeof GROUPS;

type Unit = 'B' | 'ms' | 'µs' | 'count' | '/s' | 'score' | 'ms/s';

// oxlint-disable-next-line visor/comments -- runs of the same code differ by the machine, which a baseline measures
/**
 * Each kind of measurement, its unit, and how much worse it may get before a comparison calls it
 * a regression: more than the larger of `relative` × the earlier value and `absolute`. An app's
 * baseline knows how far each of its readings moves between runs of the same code, and that takes
 * the place of `relative`; `absolute` stays as the smallest change worth reporting. `bun run
 * bench:baseline` reports how much of each tolerance repeat runs use.
 */
const KINDS = {
  bundle: { unit: 'B', relative: 0, absolute: 1024 },
  'bundle files': { unit: 'count', relative: 0, absolute: 5 },
  micro: { unit: 'µs', relative: 0.2, absolute: 0.5 },
  visor: { unit: 'ms', relative: 0.2, absolute: 10 },
  backend: { unit: 'ms', relative: 0.2, absolute: 25 },
  server: { unit: 'ms', relative: 0.2, absolute: 2 },
  'server tail': { unit: 'ms', relative: 0.2, absolute: 4 },
  endpoint: { unit: 'ms', relative: 0.2, absolute: 1 },
  turn: { unit: 'ms', relative: 0.2, absolute: 25 },
  render: { unit: 'ms', relative: 0.2, absolute: 2 },
  lcp: { unit: 'ms', relative: 0.2, absolute: 50 },
  script: { unit: 'ms', relative: 0.2, absolute: 50 },
  // Time past 50 ms in each long task, so a task near 50 ms counts a little, not all or nothing.
  blocking: { unit: 'ms', relative: 0.2, absolute: 30 },
  'dom nodes': { unit: 'count', relative: 0.025, absolute: 25 },
  // API requests a page or a Mac screen makes as it opens; a poll landing inside the visit adds one.
  requests: { unit: 'count', relative: 0, absolute: 1 },
  heap: { unit: 'B', relative: 0.1, absolute: 1024 * 1024 },
  rss: { unit: 'B', relative: 0.1, absolute: 16 * 1024 * 1024 },
  retained: { unit: 'count', relative: 0, absolute: 5 },
  // A stream update that runs late folds two into one, so a reply's bytes and patches move a few %.
  'stream bytes': { unit: 'B', relative: 0.1, absolute: 512 },
  patches: { unit: 'count', relative: 0.1, absolute: 2 },
  // React batches a stream's updates a little differently each run, about 5% apart.
  commits: { unit: 'count', relative: 0.15, absolute: 4 },
  'commit rate': { unit: '/s', relative: 0.15, absolute: 1 },
  shift: { unit: 'score', relative: 0.25, absolute: 0.01 },
  'parts moved': { unit: 'count', relative: 0, absolute: 0 },
  // The frame's page on a CPU slowed six times, as on its board, where every timing is six times longer.
  'frame paint': { unit: 'ms', relative: 0.2, absolute: 100 },
  'frame tap': { unit: 'ms', relative: 0.2, absolute: 10 },
  // A long task is 0 or past 50 ms, so one that just crosses the line isn't a regression.
  'frame task': { unit: 'ms', relative: 0.2, absolute: 60 },
  'frame idle': { unit: 'ms', relative: 0.2, absolute: 2 },
  // A UI test's clock, which also counts XCUITest finding what it waits for.
  'ios timing': { unit: 'ms', relative: 0.2, absolute: 50 },
  // Milliseconds of hitches per second of scrolling or streaming.
  'ios hitch': { unit: 'ms/s', relative: 0.25, absolute: 1 },
  'ios cpu': { unit: 'ms', relative: 0.2, absolute: 50 },
  // Instructions retired move far less from run to run than CPU time does.
  'ios instructions': { unit: 'count', relative: 0.05, absolute: 0 },
  'ios memory': { unit: 'B', relative: 0.1, absolute: 4 * 1024 * 1024 },
  // Any change to the app's code moves its size a little.
  'ios size': { unit: 'B', relative: 0.01, absolute: 64 * 1024 },
  'mac timing': { unit: 'ms', relative: 0.2, absolute: 50 },
  'mac cpu': { unit: 'ms', relative: 0.2, absolute: 20 },
  'mac wakeups': { unit: 'count', relative: 0.2, absolute: 20 },
  'mac memory': { unit: 'B', relative: 0.1, absolute: 8 * 1024 * 1024 },
  'mac size': { unit: 'B', relative: 0.01, absolute: 64 * 1024 },
  // oxlint-disable-next-line visor/comments -- a p50 at the display refresh is stable to the microsecond
  // A p50 at the display's refresh, 6.9 ms at 144 Hz, repeats to the microsecond, so the floor is
  // well under one refresh: a p50 a refresh slower is half the frame rate.
  'mac frame': { unit: 'ms', relative: 0.2, absolute: 2 },
  'mac dropped': { unit: 'count', relative: 0.2, absolute: 10 },
  'mac hitch': { unit: 'ms/s', relative: 0.2, absolute: 40 },
  // A visit's first frame and data wait on the demo's answers, which move by a few hundred ms.
  'mac visit': { unit: 'ms', relative: 0.5, absolute: 150 },
  // A visit's requests, where a poll or a picture landing inside it adds a few.
  'mac requests': { unit: 'count', relative: 0.25, absolute: 3 },
  'mac render': { unit: 'ms/s', relative: 0.3, absolute: 30 },
  'mac gpu': { unit: 'count', relative: 0.3, absolute: 8 },
  // The longest frame of a step, which one stray stall moves the most.
  'mac worst': { unit: 'ms', relative: 0.3, absolute: 16 },
  // Main-thread stretches past a 60 Hz frame in a step.
  'mac hangs': { unit: 'count', relative: 0.5, absolute: 2 },
  // A step's time from acting to the frame that shows it.
  'mac step': { unit: 'ms', relative: 0.25, absolute: 16 },
  'lighthouse score': { unit: 'score', relative: 0, absolute: 0.055, higherIsBetter: true },
  'lighthouse timing': { unit: 'ms', relative: 0.2, absolute: 100 },
  'lighthouse blocking': { unit: 'ms', relative: 0.3, absolute: 50 },
  // oxlint-disable-next-line visor/comments
  // Chrome rounds Event Timing durations to 8 ms, and a busy frame moves one by a frame or two.
  interaction: { unit: 'ms', relative: 0.25, absolute: 24 },
} as const satisfies Record<
  string,
  { unit: Unit; relative: number; absolute: number; higherIsBetter?: true }
>;

export type Kind = keyof typeof KINDS;

const isKind = (value: unknown): value is Kind =>
  typeof value === 'string' && Object.hasOwn(KINDS, value);

const MetricSchema = z
  .object({
    name: z.string().check(z.minLength(1)),
    kind: z.custom<Kind>(isKind),
    value: z.number(),
    unit: z.enum(['B', 'ms', 'µs', 'count', '/s', 'score', 'ms/s']),
    optional: z.optional(z.boolean()),
    /** The most the metric may be, whatever it was before; past it, a comparison fails. */
    budget: z.optional(z.number()),
    target: z.optional(z.number()),
    // oxlint-disable-next-line visor/comments -- a prediction interval from the baseline's own runs
    /** In a baseline, how far 99 of 100 further runs of the same code stay under past the value. */
    noise: z.optional(z.number()),
    /** Too noisy from run to run to compare: a comparison shows it, and fails only past its budget. */
    informational: z.optional(z.boolean()),
  })
  .check(
    z.refine((metric) => metric.unit === KINDS[metric.kind].unit, {
      message: 'Metric unit does not match its kind.',
    }),
  );

export const ResultSchema = z.object({
  contractVersion: z.number().check(z.int(), z.minimum(1)),
  sha: z.string(),
  dirty: z.boolean(),
  sourceFingerprint: z.string(),
  date: z.string(),
  machine: z.object({
    host: z.string(),
    platform: z.string(),
    arch: z.string(),
    cpu: z.string(),
    cores: z.number(),
    memoryGB: z.number(),
    os: z.string(),
    bun: z.string(),
    load: z.number(),
    state: z.optional(MachineStateSchema),
  }),
  durationMs: z.number(),
  /** How many `bun run bench` runs each value is the median of: 1, or more for a baseline. */
  runs: z.number(),
  /** Set when `--only` measured some groups; baselines take only full runs. */
  focused: z.optional(z.boolean()),
  metrics: z.array(MetricSchema).check(
    z.minLength(1),
    z.refine((metrics) => new Set(metrics.map(({ name }) => name)).size === metrics.length, {
      message: 'Duplicate metric names.',
    }),
  ),
});

export type Metric = z.infer<typeof MetricSchema>;

export type Result = z.infer<typeof ResultSchema>;

export const measured = (kind: Kind, name: string, value: number, budget?: number): Metric => ({
  name,
  kind,
  value,
  unit: KINDS[kind].unit,
  ...(budget === undefined ? {} : { budget }),
});

export const allowance = ({ kind, value, noise }: Pick<Metric, 'kind' | 'value' | 'noise'>) =>
  Math.max(noise ?? KINDS[kind].relative * Math.abs(value), KINDS[kind].absolute);

export const worsening = (kind: Kind, before: number, after: number) =>
  'higherIsBetter' in KINDS[kind] ? before - after : after - before;

export const inGroup = (metric: Metric, group: Group) =>
  GROUPS[group].some((prefix) => metric.name.startsWith(prefix));

export const median = (values: number[]) => percentile(values, 0.5);

export const percentile = (values: number[], fraction: number) => {
  const sorted = values.toSorted((a, b) => a - b);

  if (!sorted.length) return Number.NaN;

  const at = (sorted.length - 1) * fraction;
  const low = Math.floor(at);
  const high = Math.ceil(at);

  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
};

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB'];

export const formatValue = (value: number, unit: Unit) => {
  if (!Number.isFinite(value)) return '-';

  if (unit === 'B') {
    let scaled = value;
    let index = 0;

    while (Math.abs(scaled) >= 1024 && index < BYTE_UNITS.length - 1) {
      scaled /= 1024;
      index += 1;
    }

    return `${scaled.toFixed(index ? 1 : 0)} ${BYTE_UNITS[index]}`;
  }

  if (unit === 'count') return String(Math.round(value));

  if (unit === 'score') return value.toFixed(3);

  return `${value.toFixed(value < 10 ? 2 : 1)} ${unit}`;
};

export const table = (rows: string[][]) => {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));

  return rows
    .map((row) =>
      row
        .map((cell, column) =>
          column === 0 ? cell.padEnd(widths[column]) : cell.padStart(widths[column]),
        )
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
};

/** Hostnames and OS patch releases do not identify a bench environment. */
export const environmentDifferences = (before: Result['machine'], after: Result['machine']) => {
  const fields = ['platform', 'arch', 'cpu', 'cores', 'bun'] as const;

  return fields
    .filter((field) => before[field] !== after[field])
    .map((field) => `${field}: ${before[field]} vs ${after[field]}`);
};

export const assertMeasurementContract = (result: Result) => {
  if (!result.metrics.length) throw new Error('Bench result has no metrics.');

  ResultSchema.parse(result);
};

export const assertMetricMetadata = (before: Metric, after: Metric) => {
  if (before.kind !== after.kind || before.unit !== after.unit) {
    throw new Error(
      `Metric metadata changed for ${after.name} (kind or unit). Remeasure the baseline and version the contract when changing measurements.`,
    );
  }
};
