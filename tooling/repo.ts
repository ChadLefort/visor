import { resolve } from 'node:path';

/** The repository's root folder. */
export const ROOT = resolve(import.meta.dir, '..');

/** The branch a change is compared with unless another is named. */
export const BASE = 'main';

/** Git's output for `args` in `cwd`, or nothing when it fails. */
export const git = (cwd: string, args: string[]) => {
  const { exitCode, stdout } = Bun.spawnSync(['git', ...args], { cwd, env: process.env });

  return exitCode === 0 ? stdout.toString() : undefined;
};

const lines = (output: string | undefined) => output?.split('\n').filter(Boolean);

/** What differs from `base` in the checkout, uncommitted and new files too, as `--changed` reads it. */
export const changedFiles = (cwd: string, base: string) => {
  const tracked = lines(git(cwd, ['diff', '--name-only', base, '--']));
  const added = lines(git(cwd, ['ls-files', '--others', '--exclude-standard']));

  return tracked && added ? [...tracked, ...added] : undefined;
};

/**
 * Runs `command` from the root with the terminal, passing `forward` on to it while it runs so
 * Ctrl-C stops it rather than leaving it behind. Its exit code.
 */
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
