import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { refusingTools, testEnvironment } from '@visor/testing/isolation';
import * as z from 'zod/mini';

import { root } from './build';
import { measured, type Metric } from './metrics';
import { ownChild } from './process';

/**
 * The most each request may take, in milliseconds of the backend's own time, on a profile with 300
 * chats, nine in ten archived, a 300-turn conversation and 300 to-dos. Each is several times what
 * the request should cost, so a busy machine doesn't trip it and a handler that reads every chat
 * or the whole transcript again does. Raise one only for work the answer needs.
 */
export const ENDPOINT_BUDGETS: Record<string, number> = {
  dashboard: 5,
  'dashboard after a change': 5,
  'dashboard full reread': 8,
  'archived page (50 rows)': 15,
  'conversation open (300 turns)': 3,
  'conversation open after a commit (300 turns)': 3,
  'conversation settings (300 turns)': 3,
  'send message (300 turns)': 5,
  'rename chat': 3,
  pin: 3,
  archive: 3,
  snooze: 3,
  'clear notice': 5,
  'to-do check off': 3,
  'to-do list (300)': 8,
  'code folders': 5,
  'model list': 3,
  'instances (one away)': 5,
  settings: 3,
};

/** The line the backend prints once it has timed every request. */
export const TIMINGS_LINE = 'endpoint timings: ';

const TimingsSchema = z.array(z.object({ name: z.string(), ms: z.number() }));

/** The backend's timings as metrics with their budgets; each budget needs a timing, and each timing one. */
export const endpointMetrics = (output: string): Metric[] => {
  const line = output.split('\n').find((candidate) => candidate.startsWith(TIMINGS_LINE));

  if (!line) throw new Error(`The endpoint backend printed no timings:\n${output.slice(-2000)}`);

  const timings = TimingsSchema.parse(JSON.parse(line.slice(TIMINGS_LINE.length)));
  const timed = new Set(timings.map(({ name }) => name));
  const untimed = Object.keys(ENDPOINT_BUDGETS).filter((name) => !timed.has(name));

  if (untimed.length) throw new Error(`No timing for the budgeted ${untimed.join(', ')}.`);

  return timings.map(({ name, ms }) => {
    if (!Object.hasOwn(ENDPOINT_BUDGETS, name)) throw new Error(`${name} has no budget.`);

    return measured('endpoint', `endpoint: ${name}`, ms, ENDPOINT_BUDGETS[name]);
  });
};

/**
 * Times the requests behind the app's controls and page loads in a fixture backend of the bench's
 * own: a Bun process with a throwaway home and the test suite's guards, so it never reads the
 * owner's profile or starts a real CLI. Requests go straight to the API's handler, with no HTTP or
 * browser between, so the numbers are the backend's own.
 */
export const measureEndpoints = async (): Promise<Metric[]> => {
  const home = await mkdtemp(join(tmpdir(), 'visor-bench-endpoints-'));

  const child = Bun.spawn(
    [process.execPath, '--no-env-file', join(import.meta.dir, 'endpoint-backend.ts')],
    {
      cwd: root,
      env: {
        ...testEnvironment(home, refusingTools(home)),
        PI_CODING_AGENT_DIR: join(home, '.pi/agent'),
        CLAUDE_CONFIG_DIR: join(home, '.claude'),
        // The same temporary folder as the bench's, which the backend checks its home is in.
        TMPDIR: tmpdir(),
        NO_COLOR: '1',
      },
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

    if (code !== 0)
      throw new Error(`The endpoint backend failed:\n${(stdout + stderr).slice(-4000)}`);

    return endpointMetrics(stdout);
  } finally {
    await stop();
    await rm(home, { recursive: true, force: true });
  }
};
