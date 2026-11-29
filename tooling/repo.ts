import { resolve } from 'node:path';

export const ROOT = resolve(import.meta.dir, '..');

export const BASE = 'main';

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
