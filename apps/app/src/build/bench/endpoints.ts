import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { refusingTools, testEnvironment } from '@visor/testing/isolation/isolation';

import { root } from './build';
import { childMetrics } from './child-timings';
import type { ExpectedTimings } from './child-timings';
import type { Metric } from './metrics';
import { runChild } from './process';

/**
 * The most each request may take, in milliseconds of the backend's own time, on a profile with 300
 * chats, nine in ten archived, a 300-turn conversation and 300 todos. Each is several times what
 * the request should cost, so a busy machine doesn't trip it and a handler that reads every chat
 * or the whole transcript again does. Raise one only for work the answer needs.
 */
const ENDPOINT_BUDGETS: Record<string, number> = {
  dashboard: 5,
  'dashboard after a change': 5,
  'dashboard full reread': 8,
  'archived page (50 rows)': 15,
  'conversation open (300 turns)': 3,
  'conversation open after a commit (300 turns)': 3,
  'conversation follow after a step (30 pictures)': 3,
  'conversation follow after a step (3,000 calls)': 3,
  'conversation settings (300 turns)': 3,
  'send message (300 turns)': 5,
  'rename chat': 3,
  pin: 3,
  archive: 3,
  snooze: 3,
  'clear notice': 5,
  'todo check off': 3,
  'todo list (300)': 8,
  'code folders': 5,
  'code highlight (1,000 lines)': 150,
  'model list': 3,
  'instances (one away)': 5,
  settings: 3,
};

const ENDPOINT_TIMINGS = Object.fromEntries(
  Object.entries(ENDPOINT_BUDGETS).map(([name, budget]) => [
    name,
    { kind: 'endpoint' as const, budget },
  ]),
) satisfies ExpectedTimings;

export const measureEndpoints = async (): Promise<Metric[]> => {
  const home = await mkdtemp(join(tmpdir(), 'visor-bench-endpoints-'));

  try {
    const output = await runChild(
      'The endpoint backend',
      [process.execPath, '--no-env-file', join(import.meta.dir, 'endpoint-backend.ts')],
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

    return childMetrics('endpoint', output, ENDPOINT_TIMINGS);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
};
