import { chromeExecutable } from '@visor/testing/browser/chrome';

import { root } from './build';
import { childMetrics } from './child-timings';
import type { ExpectedTimings } from './child-timings';
import type { Metric } from './metrics';
import { runChild } from './process';

/**
 * Each of the frame's timings, on a CPU slowed six times as on its board: its kind, and for the
 * ones the frame promises, the most it may take whatever the baseline holds. The first idle paint
 * and photo are what the owner waits for each morning, and a tap must answer within 100 ms.
 */
export const FRAME_TIMINGS: ExpectedTimings = {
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

  return childMetrics('frame', output, FRAME_TIMINGS);
};
