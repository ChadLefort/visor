import { execa } from 'execa';

import { normalizeSubprocessColorEnv } from './color-env';
import { errorMessage } from './error-message';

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

// The child and everything it starts inherit this env, so normalizing it here is enough.
const buildExecOptions = (options?: ExecOptions) => ({
  cwd: options?.cwd,
  env: normalizeSubprocessColorEnv(options?.env ? { ...process.env, ...options.env } : process.env),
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

// Inherited stdio is only suitable outside the TUI.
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

export const runShell = async (command: string, options?: ExecOptions): Promise<ExecResult> => {
  try {
    return toExecResult(
      await execa(command, {
        ...buildExecOptions(options),
        shell: true,
        cancelSignal: options?.signal,
        forceKillAfterDelay: 1000,
      }),
    );
  } catch (error) {
    return { exitCode: 1, stdout: '', stderr: errorMessage(error) };
  }
};
