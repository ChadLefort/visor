import { chromeExecutable } from '@visor/testing/browser/chrome';
import * as z from 'zod/mini';

import { root } from './build';
import { measured } from './metrics';
import type { Kind, Metric } from './metrics';
import { runChild } from './process';

export const FRAME_TIMINGS_LINE = 'frame timings: ';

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
  'largest QR code': { kind: 'frame task', budget: 500 },
};

const TimingsSchema = z.array(z.object({ name: z.string(), ms: z.number() }));

export const frameMetrics = (output: string): Metric[] => {
  const line = output.split('\n').find((candidate) => candidate.startsWith(FRAME_TIMINGS_LINE));

  if (!line) throw new Error(`The frame's bench printed no timings:\n${output.slice(-2000)}`);

  const timings = TimingsSchema.parse(JSON.parse(line.slice(FRAME_TIMINGS_LINE.length)));
  const timed = new Set(timings.map(({ name }) => name));
  const untimed = Object.keys(FRAME_TIMINGS).filter((name) => !timed.has(name));

  if (untimed.length) throw new Error(`The frame's bench didn't time ${untimed.join(', ')}.`);

  return timings.map(({ name, ms }) => {
    const timing = FRAME_TIMINGS[name];

    if (!timing) throw new Error(`The frame's bench timed ${name}, which the bench doesn't know.`);

    return measured(timing.kind, `frame: ${name}`, ms, timing.budget);
  });
};

export const measureFrame = async (): Promise<Metric[]> => {
  const chrome = chromeExecutable();

  const output = await runChild(
    "The frame's bench",
    [
      process.execPath,
      'run',
      '--cwd',
      '../frame',
      'bench',
      ...(chrome === undefined ? [] : ['--chrome', chrome]),
    ],
    { cwd: root, env: { ...process.env, NO_COLOR: '1' } },
  );

  return frameMetrics(output);
};
