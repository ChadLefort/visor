import { chromeExecutable } from '@visor/testing/chrome';
import * as z from 'zod/mini';

import { root } from './build';
import { type Kind, measured, type Metric } from './metrics';
import { ownChild } from './process';

/** The line the frame's bench prints once it has timed everything. */
export const TIMINGS_LINE = 'frame timings: ';

/**
 * Each of the frame's timings, on a CPU slowed six times as on its board: its kind, and for the
 * ones the frame promises, the most it may take whatever the baseline holds. The first idle paint
 * and photo are what the owner waits for each morning, and a tap must answer within 100 ms.
 */
export const FRAME_TIMINGS: Record<string, { kind: Kind; budget?: number }> = {
  'first idle paint': { kind: 'frame paint', budget: 2500 },
  'first photo': { kind: 'frame paint', budget: 2500 },
  'tap to click': { kind: 'frame tap' },
  'tap to commit': { kind: 'frame tap' },
  'tap to today': { kind: 'frame tap', budget: 100 },
  'longest task on wake': { kind: 'frame task', budget: 200 },
  'longest task switching tabs': { kind: 'frame task', budget: 200 },
  'longest task on an update': { kind: 'frame task', budget: 200 },
  'idle today update': { kind: 'frame idle' },
  'idle home update': { kind: 'frame idle' },
  'idle minute tick': { kind: 'frame idle' },
};

const TimingsSchema = z.array(z.object({ name: z.string(), ms: z.number() }));

/** The frame's timings as metrics; each named timing must be there, and nothing else. */
export const frameMetrics = (output: string): Metric[] => {
  const line = output.split('\n').find((candidate) => candidate.startsWith(TIMINGS_LINE));

  if (!line) throw new Error(`The frame's bench printed no timings:\n${output.slice(-2000)}`);

  const timings = TimingsSchema.parse(JSON.parse(line.slice(TIMINGS_LINE.length)));
  const timed = new Set(timings.map(({ name }) => name));
  const untimed = Object.keys(FRAME_TIMINGS).filter((name) => !timed.has(name));

  if (untimed.length) throw new Error(`The frame's bench didn't time ${untimed.join(', ')}.`);

  return timings.map(({ name, ms }) => {
    const timing = FRAME_TIMINGS[name];

    if (!timing) throw new Error(`The frame's bench timed ${name}, which the bench doesn't know.`);

    return measured(timing.kind, `frame: ${name}`, ms, timing.budget);
  });
};

/**
 * The frame's page on the frame's stand-in Visor, in the bench's Chrome: the frame's own bench
 * (`bun run --cwd apps/frame bench`) builds it, drives it and prints its timings.
 */
export const measureFrame = async (): Promise<Metric[]> => {
  const chrome = chromeExecutable();

  const child = Bun.spawn(
    [
      process.execPath,
      'run',
      '--cwd',
      '../frame',
      'bench',
      ...(chrome === undefined ? [] : ['--chrome', chrome]),
    ],
    {
      cwd: root,
      env: { ...process.env, NO_COLOR: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
      detached: true,
    },
  );

  const stop = ownChild(child);

  try {
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    if (code !== 0) throw new Error(`The frame's bench failed:\n${(stdout + stderr).slice(-4000)}`);

    return frameMetrics(stdout);
  } finally {
    await stop();
  }
};
