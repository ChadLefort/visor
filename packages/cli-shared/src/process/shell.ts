import { execa } from 'execa';

import { errorMessage } from '../error-message';

export type ExecResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

type ExecOptions = {
  cwd?: string;
  signal?: AbortSignal;
  env?: Record<string, string>;
};

const childEnv = (extra?: Record<string, string>) => {
  const env: NodeJS.ProcessEnv = { ...process.env, ...extra };

  // oxlint-disable-next-line visor/comments -- Node warns when a child gets these beside FORCE_COLOR, which Nx sets on its workers.
  delete env.NO_COLOR;
  delete env.NODE_DISABLE_COLORS;

  if (env.FORCE_COLOR === '0' || env.FORCE_COLOR === 'false') delete env.FORCE_COLOR;

  // oxlint-disable-next-line visor/comments -- visor-wrapper.sh names a new file each run, and Nx rebuilds its graph when any variable changes.
  delete env.VISOR_CD_FILE;

  return env;
};

const buildExecOptions = (options?: ExecOptions) => ({
  cwd: options?.cwd,
  env: childEnv(options?.env),
  extendEnv: false,
  reject: false,
});

const toExecResult = (result: {
  exitCode?: number | null;
  stdout?: string;
  stderr?: string;
}): ExecResult => ({
  exitCode: result.exitCode ?? 1,
  stdout: result.stdout ?? '',
  stderr: result.stderr ?? '',
});

export const runForeground = async (
  command: string,
  args: string[],
  options?: ExecOptions,
): Promise<number> => {
  try {
    const result = await execa(command, args, { ...buildExecOptions(options), stdio: 'inherit' });

    // Ctrl-C in the child is how a dev server is stopped, not a failure.
    if (result.exitCode === 130) return 0;

    return result.exitCode ?? 1;
  } catch (error) {
    process.stderr.write(`runForeground failed: ${errorMessage(error)}\n`);

    return 1;
  }
};

export const runCapture = async (
  command: string,
  args: string[],
  options?: ExecOptions,
): Promise<ExecResult> => {
  try {
    return toExecResult(
      await execa(command, args, {
        ...buildExecOptions(options),
        cancelSignal: options?.signal,
        forceKillAfterDelay: 1000,
      }),
    );
  } catch (error) {
    return { exitCode: 1, stdout: '', stderr: errorMessage(error) };
  }
};

export const openInBrowser = async (url: string) =>
  (await runCapture(process.platform === 'darwin' ? 'open' : 'xdg-open', [url])).exitCode === 0;
