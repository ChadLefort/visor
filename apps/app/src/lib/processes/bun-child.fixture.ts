import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const homes: string[] = [];

/**
 * A home of its own for a child process. Bun gives up on a test that runs out of time without
 * finishing it, so `removeChildHomes` in `afterEach` takes these away rather than a `finally`.
 */
export const childHome = async (prefix: string) => {
  const home = await mkdtemp(join(tmpdir(), prefix));

  homes.push(home);

  return home;
};

export const removeChildHomes = () =>
  Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true })));

/**
 * Runs Bun with only `env`, plus the transpiler cache the test run shares, so a child with a fresh
 * home doesn't transpile the whole server again. Bun stops a child still running when its test times
 * out.
 */
export const runBun = async (
  args: string[],
  env: Record<string, string | undefined>,
  cwd?: string,
) => {
  const child = Bun.spawn([process.execPath, '--no-env-file', ...args], {
    cwd,
    env: {
      ...env,
      BUN_RUNTIME_TRANSPILER_CACHE_PATH: process.env.BUN_RUNTIME_TRANSPILER_CACHE_PATH,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [status, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);

  return { status, stdout, stderr, output: stdout + stderr };
};
