// The gh and git commands the server runs for CI and pull requests, and the rules they share.
import { realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import type { ExecutionEnv, ShellExecOptions } from '@earendil-works/pi-durable/env';
import { branchBelongsTo, OBJECT_ID } from '@visor/shared/github';
import { CHAT_ID, isTaskKey } from '@visor/shared/tasks/local-tasks';

import { capture } from '@/server/processes/capture';
import { gitCommand, gitEnvironment } from '@/server/processes/git';

import { ghFailure, startFailure } from './failures';
import { boundJobLog } from './rest';

/** gh never prompts or pages when the server runs it. */
const GH_ENVIRONMENT = { GH_PROMPT_DISABLED: '1', GH_PAGER: '', PAGER: '' } as const;

/** The most stderr a gh or git command may print before its read fails, and the stdout kept by default. */
export const COMMAND_OUTPUT_LIMIT = 16_000;

/** How long one CI view, jobs or log read may take from request to answer. */
export const CI_READ_DEADLINE_MS = 45_000;

/** Runs one command in a conversation's environment; tests and the demo pass their own. */
export type CommandRunner = (
  env: ExecutionEnv,
  argv: readonly string[],
  options: ShellExecOptions,
  context: Context,
) => ReturnType<ExecutionEnv['exec']>;

export const runInEnvironment: CommandRunner = (env, argv, options, context) =>
  env.exec(argv, options, context);

/** A command that ran but couldn't be read; `cause` says why, `message` is safe to show. */
class CommandError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CommandError';
  }
}

/** Runs `gh` as the owner, with optional stdin, and returns stdout. */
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

    if (!result.ok)
      throw ghFailure(result, {
        cause: {
          command: args.slice(0, 2),
          code: result.code,
          signal: result.signal,
          overLimit: result.overLimit,
        },
      });

    return result.stdout;
  };

export const runGh = ghAt('gh');

/** gh's options with its environment, so it never waits on a prompt or a pager. */
export const withGhEnvironment = (
  argv: readonly string[],
  options: ShellExecOptions,
): ShellExecOptions =>
  argv[0] === 'gh'
    ? {
        ...options,
        env: { ...options.env, ...GH_ENVIRONMENT },
        inheritEnv: options.inheritEnv ?? true,
      }
    : options;

export type BoundedRun = {
  cwd: string;
  context: Context;
  run?: CommandRunner;
  /** Seconds. */
  timeout?: number;
  /** The whole environment, in place of Visor's own. */
  environment?: Record<string, string>;
  /** The most stdout kept; the start is dropped past it and `truncated` is set. */
  limit?: number;
};

/** Runs a command and keeps the end of its stdout, up to `limit`. */
export const runBounded = async (
  env: ExecutionEnv,
  argv: readonly string[],
  {
    cwd,
    context,
    run = runInEnvironment,
    timeout = 360,
    environment,
    limit = COMMAND_OUTPUT_LIMIT,
  }: BoundedRun,
) => {
  // A run stopped before this one began starts nothing.
  context.abortSignal?.throwIfAborted();

  let stdout = '';
  let truncated = false;

  const options: ShellExecOptions = {
    cwd,
    timeout,
    ...(environment ? { env: environment, inheritEnv: false } : {}),
    onOutput: (text, _context, info) => {
      if (info.stream === 'stderr') return;

      truncated ||= stdout.length + text.length > limit;
      stdout = (stdout + text).slice(-limit);
    },
  };

  const result = await run(env, argv, withGhEnvironment(argv, options), context);

  context.abortSignal?.throwIfAborted();

  return { stdout, truncated, exitCode: result.ok ? result.value.exitCode : null };
};

/** Git in a checkout, through `runBounded`: trimmed stdout, or a `CommandError`. */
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

    if (result.exitCode !== 0 || result.truncated)
      throw new CommandError('Git could not establish the exact ticket checkout identity.', {
        cause: { argv: args, exitCode: result.exitCode, truncated: result.truncated },
      });

    return result.stdout.trim();
  };

/**
 * The checkout at `cwd`: its root, which must be `cwd` itself, the branch it's on and its HEAD
 * commit. `git` keeps running in that root.
 */
const readCheckout = async (
  env: ExecutionEnv,
  cwd: string,
  context: Context,
  run?: CommandRunner,
) => {
  if (!isAbsolute(cwd)) throw new CommandError('An absolute checkout is required.');

  const root = await realpath(cwd);
  const git = checkoutGit(env, root, context, run);

  if ((await realpath(await git(['rev-parse', '--show-toplevel']))) !== root)
    throw new CommandError('The ticket workspace must be the exact checkout root.');

  const [branch, head] = await Promise.all([
    git(['branch', '--show-current']),
    git(['rev-parse', '--verify', 'HEAD^{commit}']),
  ]);

  if (!OBJECT_ID.test(head)) throw new CommandError('Invalid local commit identity.');

  return { cwd: root, branch, head, git };
};

export type Checkout = Awaited<ReturnType<typeof readCheckout>>;

/** A task's checkout, on the task's own branch; a chat works on whatever branch it chose. */
export const readTaskCheckout = async (
  env: ExecutionEnv,
  cwd: string,
  key: string,
  context: Context,
  run?: CommandRunner,
) => {
  if (!isTaskKey(key)) throw new CommandError('A valid task key is required.');

  const checkout = await readCheckout(env, cwd, context, run);

  if (!CHAT_ID.test(key) && !branchBelongsTo(checkout.branch, key))
    throw new CommandError('The current branch does not belong to this task.');

  return checkout;
};

// The byte-order mark stays: it starts each step's section in the log view.
const stripLogControls = (value: string) =>
  Bun.stripANSI(value).replace(/[\p{Cc}\p{Cf}]/gu, (character) =>
    character === '\n' || character === '\t' || character === '﻿' ? character : '',
  );

/** A job log as the views show it: no colors or control characters, and its end when too long. */
export const cleanJobLog = (log: string) => boundJobLog(stripLogControls(log));
