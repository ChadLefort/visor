import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { parseEnv } from 'node:util';

import { SCRIPT_TIMEOUT_MINUTES } from '@visor/shared/crons';

import { killWithGrace, signalGroup } from '@/lib/process-termination.server';

/** Each stream keeps this much, so a chatty script can't flood the prompt. */
const OUTPUT_LIMIT = 64_000;
const TIMEOUT_MS = SCRIPT_TIMEOUT_MINUTES * 60_000;

/** How long a stopped script gets before SIGKILL, and then before its output is let go. */
const KILL_GRACE_MS = 5_000;
const NAME = /^[\w-][\w.-]{0,199}$/;

// Scripts carry no exec bit when copied around, so each kind names its runner.
const bun = (path: string) => [process.execPath, 'run', path];

const RUNNERS: Record<string, (path: string) => string[]> = {
  '.ts': bun,
  '.js': bun,
  '.mjs': bun,
  '.sh': (path) => ['/bin/bash', path],
  '.py': (path) => ['python3', path],
};

// Tests, type declarations and config files sit beside scripts without being ones.
const isScript = (name: string) =>
  NAME.test(name) && extname(name) in RUNNERS && !/\.(test|d)\.[^.]+$/.test(name);

export type ScriptResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

const collect = (limit: number) => {
  let text = '';

  return {
    add: (chunk: Buffer) => {
      if (text.length < limit) text += chunk.toString('utf8');
    },
    read: () =>
      text.length > limit ? `${text.slice(0, limit)}\n…cut at ${limit} characters` : text,
  };
};

type ScriptProcess = ChildProcessWithoutNullStreams;

type ScriptRunOptions = {
  args?: string[];
  signal?: AbortSignal;
  env?: Record<string, string>;
  timeoutMs?: number;
};

// A script that ignores SIGTERM is killed, and one that leaves something holding its output
// open is let go, so a cron run or a tool call always ends.
const stopper = (
  child: ScriptProcess,
  exited: (exitCode: number | null) => void,
  timers: ReturnType<typeof setTimeout>[],
  grace: number,
) => {
  let stopping = false;

  return () => {
    if (stopping) return;

    stopping = true;
    timers.push(
      killWithGrace(
        (signal) => signalGroup(child, signal),
        grace,
        () => {
          timers.push(
            setTimeout(() => {
              child.stdout.destroy();
              child.stderr.destroy();
              exited(child.exitCode);
            }, grace),
          );
        },
      ),
    );
  };
};

const supervise = async (
  child: ScriptProcess,
  { signal, timeoutMs, grace }: { signal?: AbortSignal; timeoutMs: number; grace: number },
): Promise<ScriptResult> => {
  const stdout = collect(OUTPUT_LIMIT);
  const stderr = collect(OUTPUT_LIMIT);
  const exited = Promise.withResolvers<number | null>();
  const timers: ReturnType<typeof setTimeout>[] = [];
  const stop = stopper(child, exited.resolve, timers, grace);
  let timedOut = false;

  timers.push(
    setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs),
  );

  signal?.addEventListener('abort', stop, { once: true });

  if (signal?.aborted) stop();

  child.stdout.on('data', stdout.add);
  child.stderr.on('data', stderr.add);
  child.on('error', (error) => {
    stderr.add(Buffer.from(error.message));
    exited.resolve(null);
  });
  child.on('close', exited.resolve);

  const exitCode = await exited.promise;

  for (const timer of timers) clearTimeout(timer);

  signal?.removeEventListener('abort', stop);
  signal?.throwIfAborted();

  return { exitCode, stdout: stdout.read(), stderr: stderr.read(), timedOut };
};

/**
 * The owner's scripts: files at the top of `folder`, run with its `.env` and whatever `env` adds,
 * such as Home Assistant from Connectors. Helpers belong in a subfolder so they aren't listed.
 */
export const createScripts = (options: {
  folder: string;
  env?: () => Promise<Record<string, string>>;
  timeoutMs?: number;
  killGraceMs?: number;
}) => {
  const { folder } = options;
  const grace = options.killGraceMs ?? KILL_GRACE_MS;

  const list = async () => {
    const entries = await readdir(folder, { withFileTypes: true }).catch(
      () => /* A profile with no readable scripts folder offers no scripts. */ [],
    );

    return entries
      .filter((entry) => entry.isFile() && isScript(entry.name))
      .map((entry) => entry.name)
      .sort();
  };

  const environment = async () => ({
    ...process.env,
    ...parseEnv(
      await Bun.file(join(folder, '.env'))
        .text()
        .catch(
          () => /* The optional scripts env file contributes no overrides when unreadable. */ '',
        ),
    ),
    ...(await options.env?.()),
    VISOR_SCRIPTS: folder,
  });

  /** `env` adds to what every script gets, like the time a cron run was due. */
  const run = async (
    name: string,
    {
      args = [],
      signal,
      env = {},
      timeoutMs = options.timeoutMs ?? TIMEOUT_MS,
    }: ScriptRunOptions = {},
  ): Promise<ScriptResult> => {
    if (!(await list()).includes(name)) throw new Error(`There's no script called ${name}.`);

    const [file = '', ...rest] = RUNNERS[extname(name)]?.(join(folder, name)) ?? [];

    const scriptEnv = { ...(await environment()), ...env };

    // Checked after the environment loads, so an abort while it loaded still stops the run.
    signal?.throwIfAborted();

    // Its own process group, so stopping it also stops whatever it started.
    const child = spawn(file, [...rest, ...args], { cwd: folder, env: scriptEnv, detached: true });

    return supervise(child, { signal, timeoutMs, grace });
  };

  return { folder, list, run };
};

export type Scripts = ReturnType<typeof createScripts>;

const fence = (text: string) => {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length));

  return '`'.repeat(longest + 1);
};

export const fenced = (text: string) => {
  const marks = fence(text);

  return `${marks}\n${text.trimEnd()}\n${marks}`;
};

export const describeFailure = (
  name: string,
  { exitCode, timedOut }: ScriptResult,
  timeoutMinutes = SCRIPT_TIMEOUT_MINUTES,
) => {
  if (timedOut)
    return `${name} was stopped after ${timeoutMinutes} ${timeoutMinutes === 1 ? 'minute' : 'minutes'}`;

  return exitCode === null ? `${name} couldn't start` : `${name} failed with exit code ${exitCode}`;
};
