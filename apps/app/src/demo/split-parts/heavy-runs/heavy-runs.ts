import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { PlayCommand } from '~/demo/sealed';

type HeavyRun = { command: string; script: string; path: string; seconds: number };

export const E2E_RUN: HeavyRun = {
  command: 'bun run e2e',
  script: join(import.meta.dir, 'e2e-run.ts'),
  path: 'e2e/run.ts',
  seconds: 4.7,
};

export const LOAD_RUN: HeavyRun = {
  command: 'bun run load --visitors 10000',
  script: join(import.meta.dir, 'load-run.ts'),
  path: 'load/run.ts',
  seconds: 3.7,
};

const sourceOf = ({ script }: HeavyRun) => readFileSync(script, 'utf8');

export const HEAVY_RUN_FILES = {
  [E2E_RUN.path]: sourceOf(E2E_RUN),
  [LOAD_RUN.path]: sourceOf(LOAD_RUN),
  'package.json': `${JSON.stringify(
    {
      name: 'test-chambers',
      private: true,
      type: 'module',
      scripts: {
        e2e: `bun ${E2E_RUN.path} --seconds ${E2E_RUN.seconds}`,
        load: `bun ${LOAD_RUN.path} --seconds ${LOAD_RUN.seconds}`,
      },
    },
    null,
    2,
  )}\n`,
};

// oxlint-disable-next-line visor/comments -- whoever reaches a sealed demo can edit its repository
/**
 * Runs the demo's own copy of a heavy script, never the repository's, which anyone who reaches a
 * sealed demo can change.
 */
export const playHeavyRuns =
  (runs: readonly HeavyRun[] = [E2E_RUN, LOAD_RUN]): PlayCommand =>
  (command, signal) => {
    const run = runs.find((item) => item.command === command.trim());

    if (!run) return undefined;

    const child = Bun.spawn(
      [
        process.execPath,
        run.script,
        ...run.command.split(' ').slice(3),
        '--seconds',
        String(run.seconds),
      ],
      {
        cwd: import.meta.dir,
        env: { HOME: process.env.HOME },
        stdin: 'ignore',
        stderr: 'ignore',
        signal,
      },
    );

    return { output: child.stdout.pipeThrough(new TextDecoderStream()), done: child.exited };
  };
