import * as z from 'zod/mini';

import { measured, median, percentile } from './metrics';
import type { Kind, Metric } from './metrics';

const ReportSchema = z.object({
  launch: z.object({ firstFrameMs: z.number(), contentMs: z.number(), openedAtSize: z.boolean() }),
  display: z.object({
    nominalHz: z.number(),
    refreshMs: z.number().check(z.positive()),
    width: z.number(),
    height: z.number(),
  }),
});

const IdleWindowsSchema = z
  .array(z.object({ cpuMs: z.number(), wakeups: z.number() }))
  .check(z.minLength(1));

const FRAME_SCRIPTS = [
  'scroll long chat',
  'scroll heavy chat',
  'drawer drag',
  'streaming',
  'typing',
] as const;

const FramesSchema = z.array(z.array(z.number()).check(z.minLength(1))).check(z.minLength(1));

const MeasurementsSchema = z.object({
  os: z.string(),
  appBytes: z.number(),
  launches: z.array(ReportSchema).check(z.minLength(1)),
  idle: z.object({
    ...ReportSchema.shape,
    idle: z.object({ visible: IdleWindowsSchema, occluded: IdleWindowsSchema }),
  }),
  browse: z
    .array(
      z.object({
        ...ReportSchema.shape,
        browse: z.object({ footprint: z.number(), peak: z.number() }),
      }),
    )
    .check(z.minLength(1)),
  frames: z.object({
    ...ReportSchema.shape,
    frames: z.object({
      'scroll long chat': FramesSchema,
      'scroll heavy chat': FramesSchema,
      'drawer drag': FramesSchema,
      streaming: FramesSchema,
      typing: FramesSchema,
    }),
  }),
});

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

const frameStats = (durations: number[], refreshMs: number) => {
  const late = durations.filter((duration) => Math.round(duration / refreshMs) > 1);

  return {
    p50: median(durations),
    p95: percentile(durations, 0.95),
    dropped: sum(late.map((duration) => Math.round(duration / refreshMs) - 1)),
    hitch: sum(late.map((duration) => duration - refreshMs)) / (sum(durations) / 1000),
  };
};

const FRAME_READINGS = [
  { name: 'frame p50', kind: 'mac frame', stat: 'p50' },
  { name: 'frame p95', kind: 'mac frame', stat: 'p95' },
  { name: 'dropped frames', kind: 'mac dropped', stat: 'dropped' },
  { name: 'hitch ratio', kind: 'mac hitch', stat: 'hitch' },
] as const satisfies { name: string; kind: Kind; stat: keyof ReturnType<typeof frameStats> }[];

export const macMetrics = (written: unknown) => {
  const { os, appBytes, launches, idle, browse, frames } = MeasurementsSchema.parse(written);
  const { display } = frames;

  if (launches.some(({ launch }) => !launch.openedAtSize)) {
    throw new Error("A launch the Mac bench timed didn't open at the bench's window size.");
  }

  const mac = (kind: Kind, name: string, values: number[]) =>
    measured(kind, `mac: ${name}`, median(values));

  const metrics: Metric[] = [
    mac(
      'mac timing',
      'cold launch',
      launches.map(({ launch }) => launch.firstFrameMs),
    ),
    mac(
      'mac timing',
      'launch to content',
      launches.map(({ launch }) => launch.contentMs),
    ),
    mac(
      'mac cpu',
      'idle cpu',
      idle.idle.visible.map(({ cpuMs }) => cpuMs),
    ),
    mac(
      'mac cpu',
      'idle cpu occluded',
      idle.idle.occluded.map(({ cpuMs }) => cpuMs),
    ),
    mac(
      'mac wakeups',
      'idle wakeups',
      idle.idle.visible.map(({ wakeups }) => wakeups),
    ),
    mac(
      'mac wakeups',
      'idle wakeups occluded',
      idle.idle.occluded.map(({ wakeups }) => wakeups),
    ),
    mac(
      'mac memory',
      'memory after browsing',
      browse.map((report) => report.browse.footprint),
    ),
    mac(
      'mac memory',
      'peak memory while browsing',
      browse.map((report) => report.browse.peak),
    ),
    ...FRAME_SCRIPTS.flatMap((script) => {
      const stats = frames.frames[script].map((durations) =>
        frameStats(durations, display.refreshMs),
      );

      return FRAME_READINGS.map(({ name, kind, stat }) =>
        mac(
          kind,
          `${script} ${name}`,
          stats.map((each) => each[stat]),
        ),
      );
    }),
    measured('mac size', 'mac: app size', appBytes),
  ];

  return {
    destination: {
      os,
      name: `a ${display.width}x${display.height} window at ${(1000 / display.refreshMs).toFixed(1)} Hz`,
    },
    metrics,
  };
};
