import { realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { withAbortSignal } from '@earendil-works/chord/context';
import type { ExecutionEnv, ShellExecOptions } from '@earendil-works/pi-durable/env';
import { OBJECT_ID } from '@visor/shared/git/commit-ids';
import { branchBelongsTo, GithubDataError } from '@visor/shared/github/github';
import { CHAT_ID, isTaskKey } from '@visor/shared/tasks/local-tasks';

import { abortable } from '~/server/cache/promises';
import { capture } from '~/server/processes/capture';
import { gitCommand, gitEnvironment } from '~/server/processes/git';

import { ghFailure, startFailure } from './failures';
import { boundJobLog } from './rest';

const GH_ENVIRONMENT = { GH_PROMPT_DISABLED: '1', GH_PAGER: '', PAGER: '' } as const;

const COMMAND_OUTPUT_LIMIT = 16_000;

export const CI_READ_DEADLINE_MS = 45_000;

export type CommandRunner = (
  env: ExecutionEnv,
  argv: readonly string[],
  options: ShellExecOptions,
  context: Context,
) => ReturnType<ExecutionEnv['exec']>;

export const runInEnvironment: CommandRunner = (env, argv, options, context) =>
  env.exec(argv, options, context);

class CommandError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CommandError';
  }
}

export type GhCommand = (
  args: string[],
  options?: { signal?: AbortSignal; input?: string },
) => Promise<string>;

// Enough for a large pull request's diff.
const GH_STDOUT_LIMIT = 16 * 1024 * 1024;

/**
 * gh at `executable` in Visor's own process, for the GitHub view. Its stderr is read only to tell
 * why it failed, since it can echo request details; a failure's cause says how gh ended instead.
 */
export const ghAt =
  (executable: string): GhCommand =>
  async (args, { signal, input } = {}) => {
    const result = await capture([executable, ...args], {
      env: { ...process.env, ...GH_ENVIRONMENT },
      input,
      signal,
      timeout: 30_000,
      maxBuffer: GH_STDOUT_LIMIT,
    }).catch((error: unknown) => {
      throw startFailure(error);
    });

    if (!result.ok) {
      throw ghFailure(result, {
        cause: {
          command: args.slice(0, 2),
          code: result.code,
          signal: result.signal,
          overLimit: result.overLimit,
        },
      });
    }

    return result.stdout;
  };

export type BoundedRun = {
  cwd: string;
  context: Context;
  run?: CommandRunner;
  timeout?: number;
  environment?: Record<string, string>;
};

export const runBounded = async (
  env: ExecutionEnv,
  argv: readonly string[],
  { cwd, context, run = runInEnvironment, timeout = 360, environment }: BoundedRun,
) => {
  context.abortSignal?.throwIfAborted();

  let stdout = '';
  let truncated = false;

  const options: ShellExecOptions = {
    cwd,
    timeout,
    ...(environment ? { env: environment, inheritEnv: false } : {}),
    onOutput: (text, _context, info) => {
      if (info.stream === 'stderr') return;

      truncated ||= stdout.length + text.length > COMMAND_OUTPUT_LIMIT;
      stdout = (stdout + text).slice(-COMMAND_OUTPUT_LIMIT);
    },
  };

  const result = await run(env, argv, options, context);

  context.abortSignal?.throwIfAborted();

  return { stdout, truncated, exitCode: result.ok ? result.value.exitCode : null };
};

const GH_JSON_LIMIT = 256 * 1024;

export type GhJsonRead = { accepted?: readonly number[]; nothingToList?: RegExp };

type GhEnding = {
  command: readonly string[];
  exitCode?: number | null;
  overLimit: boolean;
  error?: unknown;
};

const ending = ({ exitCode, overLimit }: GhEnding) => {
  if (overLimit) return 'printed more than a read needs';

  if (exitCode === undefined) return "couldn't run";

  return exitCode === null ? 'was stopped before it finished' : `exited ${exitCode}`;
};

const ghUnavailable = (ended: GhEnding) =>
  new CommandError(
    'GitHub observation unavailable, incomplete, or unauthorized. No repair was attempted.',
    {
      cause: new Error(
        `gh ${ended.command.join(' ')} ${ending(ended)}.`,
        ended.error === undefined ? undefined : { cause: ended.error },
      ),
    },
  );

// oxlint-disable-next-line visor/comments -- gh prints JSON on some nonzero exits and echoes request details
/**
 * What gh prints, parsed as JSON. Exit codes in `accepted` besides 0 still print it, like
 * `gh pr checks` with failing checks. gh is stopped once it prints more than any read needs. The
 * errors stay fixed, since gh's own text can echo request details. A read gives `nothingToList`,
 * the stderr gh prints instead of an empty list, to read as undefined; any other empty answer fails.
 */
export const ghJson = async (
  env: ExecutionEnv,
  args: readonly string[],
  {
    cwd,
    context,
    run = runInEnvironment,
    timeout = 30,
    accepted = [0],
    nothingToList,
  }: Omit<BoundedRun, 'environment'> & GhJsonRead,
): Promise<unknown> => {
  context.abortSignal?.throwIfAborted();

  const overLimit = new AbortController();

  const signal = AbortSignal.any([
    ...(context.abortSignal ? [context.abortSignal] : []),
    overLimit.signal,
  ]);

  let stdout = '';
  let stderr = '';
  let stdoutBytes = 0;
  let stderrBytes = 0;

  const options: ShellExecOptions = {
    cwd,
    timeout,
    env: GH_ENVIRONMENT,
    inheritEnv: true,
    onOutput: (text, _context, info) => {
      if (signal.aborted) return;

      if (info.stream === 'stderr') {
        stderrBytes += Buffer.byteLength(text);
        stderr += text;
      } else {
        stdoutBytes += Buffer.byteLength(text);
        stdout += text;
      }

      if (stdoutBytes > GH_JSON_LIMIT || stderrBytes > COMMAND_OUTPUT_LIMIT) overLimit.abort();
    },
  };

  let exitCode: number | null;

  try {
    const result = await abortable(
      run(env, ['gh', ...args], options, withAbortSignal(signal, context)),
      signal,
    );

    exitCode = result.ok ? result.value.exitCode : null;
  } catch (error) {
    context.abortSignal?.throwIfAborted();

    throw ghUnavailable({ command: args.slice(0, 2), overLimit: overLimit.signal.aborted, error });
  }

  context.abortSignal?.throwIfAborted();

  if (overLimit.signal.aborted || exitCode === null || !accepted.includes(exitCode)) {
    throw ghUnavailable({
      command: args.slice(0, 2),
      exitCode,
      overLimit: overLimit.signal.aborted,
    });
  }

  if (!stdout.trim()) {
    if (nothingToList?.test(stderr)) return undefined;

    if (exitCode !== 0) {
      throw ghUnavailable({ command: args.slice(0, 2), exitCode, overLimit: false });
    }
  }

  try {
    return JSON.parse(stdout) as unknown;
  } catch {
    throw new GithubDataError(
      `gh ${args.slice(0, 2).join(' ')} printed something other than JSON.`,
    );
  }
};

const checkoutGit =
  (env: ExecutionEnv, cwd: string, context: Context, run?: CommandRunner) =>
  async (args: string[]) => {
    const result = await runBounded(env, gitCommand(args), {
      cwd,
      context,
      run,
      timeout: 10,
      environment: gitEnvironment(),
    });

    if (result.exitCode !== 0 || result.truncated) {
      throw new CommandError('Git could not establish the exact ticket checkout identity.', {
        cause: { argv: args, exitCode: result.exitCode, truncated: result.truncated },
      });
    }

    return result.stdout.trim();
  };

const readCheckout = async (
  env: ExecutionEnv,
  cwd: string,
  context: Context,
  run?: CommandRunner,
) => {
  if (!isAbsolute(cwd)) throw new CommandError('An absolute checkout is required.');

  const root = await realpath(cwd);
  const git = checkoutGit(env, root, context, run);

  if ((await realpath(await git(['rev-parse', '--show-toplevel']))) !== root) {
    throw new CommandError('The ticket workspace must be the exact checkout root.');
  }

  const [branch, head] = await Promise.all([
    git(['branch', '--show-current']),
    git(['rev-parse', '--verify', 'HEAD^{commit}']),
  ]);

  if (!OBJECT_ID.test(head)) throw new CommandError('Invalid local commit identity.');

  return { cwd: root, branch, head, git };
};

export type Checkout = Awaited<ReturnType<typeof readCheckout>>;

export const readTaskCheckout = async (
  env: ExecutionEnv,
  cwd: string,
  key: string,
  context: Context,
  run?: CommandRunner,
) => {
  if (!isTaskKey(key)) throw new CommandError('A valid task key is required.');

  const checkout = await readCheckout(env, cwd, context, run);

  if (!CHAT_ID.test(key) && !branchBelongsTo(checkout.branch, key)) {
    throw new CommandError('The current branch does not belong to this task.');
  }

  return checkout;
};

// The byte-order mark stays: it starts each step's section in the log view.
const stripLogControls = (value: string) =>
  Bun.stripANSI(value).replaceAll(/[\p{Cc}\p{Cf}]/gu, (character) =>
    character === '\n' || character === '\t' || character === '﻿' ? character : '',
  );

export const cleanJobLog = (log: string) => boundJobLog(stripLogControls(log));
