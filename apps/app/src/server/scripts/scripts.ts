import { readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { parseEnv } from 'node:util';

import { bunExecutable } from '@visor/shared/build/bun-executable.node';
import { SCRIPT_TIMEOUT_MINUTES } from '@visor/shared/crons/crons';

import { capture } from '~/lib/processes/capture';

const OUTPUT_LIMIT = 64_000;
const MAX_CHARACTER_BYTES = 4;
const TIMEOUT_MS = SCRIPT_TIMEOUT_MINUTES * 60_000;

const KILL_GRACE_MS = 5000;
const NAME = /^[\w-][\w.-]{0,199}$/;

// Scripts carry no exec bit when copied around, so each kind names its runner.
const bun = (path: string) => [bunExecutable(), 'run', path];

const RUNNERS: Record<string, (path: string) => string[]> = {
  '.ts': bun,
  '.js': bun,
  '.mjs': bun,
  '.sh': (path) => ['/bin/bash', path],
  '.py': (path) => ['python3', path],
};

const isScript = (name: string) =>
  NAME.test(name) && extname(name) in RUNNERS && !/\.(test|d)\.[^.]+$/.test(name);

export type ScriptResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

const cut = (text: string) =>
  text.length > OUTPUT_LIMIT
    ? `${text.slice(0, OUTPUT_LIMIT)}\n…cut at ${OUTPUT_LIMIT} characters`
    : text;

type ScriptRunOptions = {
  args?: string[];
  signal?: AbortSignal;
  env?: Record<string, string>;
  timeoutMs?: number;
};

export const createScripts = (options: {
  folder: string;
  env?: () => Promise<Record<string, string>>;
  killGraceMs?: number;
}) => {
  const { folder: directory } = options;
  const grace = options.killGraceMs ?? KILL_GRACE_MS;

  const list = async () => {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);

    return entries
      .filter((entry) => entry.isFile() && isScript(entry.name))
      .map((entry) => entry.name)
      .sort();
  };

  const environment = async () => ({
    ...process.env,
    ...parseEnv(
      await Bun.file(join(directory, '.env'))
        .text()
        .catch(() => ''),
    ),
    ...(await options.env?.()),
    VISOR_SCRIPTS: directory,
  });

  const run = async (
    name: string,
    { args = [], signal, env = {}, timeoutMs = TIMEOUT_MS }: ScriptRunOptions = {},
  ): Promise<ScriptResult> => {
    const names = await list();

    if (!names.includes(name)) {
      throw new Error(
        `There's no script called ${name}. ${names.length ? `The scripts are: ${names.join(', ')}.` : 'The scripts directory has none.'}`,
      );
    }

    const [file = '', ...rest] = RUNNERS[extname(name)]?.(join(directory, name)) ?? [];

    const scriptEnv = { ...(await environment()), ...env };

    signal?.throwIfAborted();

    const timeout = AbortSignal.timeout(timeoutMs);

    const { code, stdout, stderr } = await capture([file, ...rest, ...args], {
      cwd: directory,
      env: scriptEnv,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      killGrace: grace,
      maxBuffer: OUTPUT_LIMIT * MAX_CHARACTER_BYTES,
      dropsOverflow: true,
    }).catch((error: unknown) => ({
      code: null,
      stdout: '',
      stderr: error instanceof Error ? error.message : String(error),
    }));

    signal?.throwIfAborted();

    return {
      exitCode: code,
      stdout: cut(stdout),
      stderr: cut(stderr),
      timedOut: timeout.aborted,
    };
  };

  return { folder: directory, list, run };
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
  if (timedOut) {
    return `${name} was stopped after ${timeoutMinutes} ${timeoutMinutes === 1 ? 'minute' : 'minutes'}`;
  }

  return exitCode === null ? `${name} couldn't start` : `${name} failed with exit code ${exitCode}`;
};
