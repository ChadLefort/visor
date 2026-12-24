import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TimedBench } from '@visor/shared/build/bench-timings';
import { refusingTools, testEnvironment } from '@visor/testing/isolation/isolation';

import { root } from './build';
import { childMetrics } from './child-timings';
import type { ExpectedTimings } from './child-timings';
import { runChild } from './process';

/** Runs `<bench>-backend.ts` in a throwaway home and reads the timings it prints. */
export const measureFixtureBackend = async (bench: TimedBench, expected: ExpectedTimings) => {
  const home = await mkdtemp(join(tmpdir(), `visor-bench-${bench}-`));

  try {
    const output = await runChild(
      `The ${bench} backend`,
      [process.execPath, '--no-env-file', join(import.meta.dir, `${bench}-backend.ts`)],
      {
        cwd: root,
        env: {
          ...testEnvironment(home, refusingTools(home)),
          PI_CODING_AGENT_DIR: join(home, '.pi/agent'),
          CLAUDE_CONFIG_DIR: join(home, '.claude'),
          TMPDIR: tmpdir(),
          NO_COLOR: '1',
        },
      },
    );

    return childMetrics(bench, output, expected);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
};
