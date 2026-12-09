import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dir, '..');

export const BASE = 'main';

export const git = (cwd: string, args: string[]) => {
  const { exitCode, stdout } = Bun.spawnSync(['git', ...args], { cwd, env: process.env });

  return exitCode === 0 ? stdout.toString() : undefined;
};

const lines = (output: string | undefined) => output?.split('\n').filter(Boolean);

const paths = (output: string | undefined) => {
  if (output === undefined) throw new Error('Git could not list the staged files.');

  return output.split('\0').filter(Boolean);
};

// oxlint-disable-next-line visor/comments -- git add stages a whole file, not the staged part
/**
 * The staged files `wanted` keeps, split by whether they also have unstaged changes. A fixer that
 * stages its fix again must leave the `partial` ones alone, or it would commit the rest.
 */
export const stagedFiles = (cwd: string, wanted: (file: string) => boolean) => {
  const unstaged = new Set(paths(git(cwd, ['diff', '--name-only', '-z'])));

  const staged = paths(
    git(cwd, ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']),
  ).filter(wanted);

  return {
    whole: staged.filter((file) => !unstaged.has(file)),
    partial: staged.filter((file) => unstaged.has(file)),
  };
};

/** What differs from `base` in the checkout, uncommitted and new files too, as `--changed` reads it. */
export const changedFiles = (cwd: string, base: string) => {
  const tracked = lines(git(cwd, ['diff', '--name-only', base, '--']));
  const added = lines(git(cwd, ['ls-files', '--others', '--exclude-standard']));

  return tracked && added ? [...tracked, ...added] : undefined;
};

export const checkoutFiles = (cwd: string, patterns: readonly string[] = []) => {
  const output = git(cwd, [
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    ...patterns,
  ]);

  if (output === undefined) throw new Error(`Git could not list the files in ${cwd}.`);

  return [...new Set(output.split('\0'))].filter((file) => file && existsSync(join(cwd, file)));
};

export const run = async (
  command: string[],
  {
    env = process.env,
    forward = ['SIGINT'],
  }: { env?: NodeJS.ProcessEnv; forward?: NodeJS.Signals[] } = {},
) => {
  const child = Bun.spawn(command, {
    cwd: ROOT,
    env,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
  });

  const handlers = forward.map((signal) => [signal, () => child.kill(signal)] as const);

  for (const [signal, handler] of handlers) process.once(signal, handler);

  try {
    return await child.exited;
  } finally {
    for (const [signal, handler] of handlers) process.removeListener(signal, handler);
  }
};
