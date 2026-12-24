import { capture } from '~/lib/processes/capture';

const DEFAULT_TIMEOUT_MS = 250;

// oxlint-disable-next-line visor/comments -- lsof's exit code and hangs on dead mounts
// Output is kept whatever the exit code: lsof exits 1 when any part of a request fails, yet prints
// what it found. The answer can't wait for the command to exit because lsof stuck on a dead mount
// may outlast even SIGKILL.
const runBoundedCommand = async (
  argv: string[],
  {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    env,
  }: { timeoutMs?: number; env?: Record<string, string | undefined> } = {},
): Promise<string | undefined> => {
  const late = Promise.withResolvers<undefined>();
  const timer = setTimeout(() => late.resolve(undefined), timeoutMs);

  try {
    return await Promise.race([
      capture(argv, { stderr: 'ignore', timeout: timeoutMs, env }).then(
        (result) => result.stdout,
        () => undefined,
      ),
      late.promise,
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const validPid = (pid: number) => Number.isSafeInteger(pid) && pid > 0;

export const lsofPaths = (output: string): string[] =>
  output
    .split('\n')
    .filter((line) => line.startsWith('n/'))
    .map((line) => line.slice(1).trim())
    .filter(Boolean);

export const readProcessLsof = (pid: number): Promise<string | undefined> =>
  validPid(pid)
    ? runBoundedCommand(['lsof', '-nP', '-Fn', '-p', String(pid)])
    : Promise.resolve(undefined);

export const readProcessCwd = async (pid: number): Promise<string | undefined> => {
  if (!validPid(pid)) {
    return undefined;
  }

  const output = await runBoundedCommand(['lsof', '-a', '-d', 'cwd', '-Fn', '-p', String(pid)]);

  return output ? lsofPaths(output)[0] : undefined;
};

export const readProcessTable = (): Promise<string | undefined> =>
  runBoundedCommand(['ps', '-eo', 'pid=,ppid=,pgid=,tpgid=,comm=,args=']);

export const readProcessLaunch = (pid: number): Promise<string | undefined> =>
  validPid(pid)
    ? runBoundedCommand(['ps', '-o', 'lstart=,args=', '-p', String(pid)], {
        env: { ...process.env, LC_ALL: 'C' },
      })
    : Promise.resolve(undefined);
