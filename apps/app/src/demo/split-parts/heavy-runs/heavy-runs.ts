import { join } from 'node:path';

import type { PlayCommand } from '~/demo/sealed';

type HeavyRun = { command: string; script: string; seconds: number };

export const E2E_RUN: HeavyRun = {
  command: 'bunx playwright test',
  script: join(import.meta.dir, 'e2e-run.ts'),
  seconds: 4.7,
};

export const LOAD_RUN: HeavyRun = {
  command: 'k6 run --stage 15s:10000 load.js',
  script: join(import.meta.dir, 'load-run.ts'),
  seconds: 3.7,
};

export const playHeavyRuns =
  (runs: readonly HeavyRun[] = [E2E_RUN, LOAD_RUN]): PlayCommand =>
  (command, signal) => {
    const run = runs.find((item) => item.command === command.trim());

    if (!run) return undefined;

    const child = Bun.spawn([process.execPath, run.script, '--seconds', String(run.seconds)], {
      cwd: import.meta.dir,
      env: { HOME: process.env.HOME },
      stdin: 'ignore',
      stderr: 'ignore',
      signal,
    });

    return { output: child.stdout.pipeThrough(new TextDecoderStream()), done: child.exited };
  };
