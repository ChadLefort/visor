import { WorkflowControlError } from '@visor/shared/responses';

import { captureGit, captureGitRecords } from '@/server/processes/git';

const READ_TIMEOUT_MS = 15_000;
const WRITE_TIMEOUT_MS = 120_000;
const SCAN_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

export type GitRun = { env?: Record<string, string>; input?: string; timeout?: number };

export type GitResult = Awaited<ReturnType<typeof captureGit>>;

/** Git's own words for why a command failed, for the owner to read. */
export const gitWords = (result: Pick<GitResult, 'stdout' | 'stderr'>) =>
  `${result.stderr}${result.stdout}`.trim();

/**
 * Git in one checkout. `run` gives the result whatever the exit code, for commands whose failure is
 * an answer, like a merge that stops on conflicts; `read` throws when Git fails. Paths are always
 * literal, so a name like `*.ts` never matches more than itself.
 */
export const gitIn = (checkout: string) => {
  const run = (args: readonly string[], { env, input, timeout }: GitRun = {}) =>
    captureGit(['--literal-pathspecs', ...args], {
      cwd: checkout,
      env,
      input,
      timeout: timeout ?? WRITE_TIMEOUT_MS,
      maxBuffer: MAX_OUTPUT_BYTES,
    });

  const failed = (result: GitResult) => {
    if (result.overLimit)
      return new WorkflowControlError('unavailable', 'Git answered with more than Visor reads.');

    return new WorkflowControlError(
      'unavailable',
      result.signal ? 'Git could not answer in time.' : `Git could not answer: ${gitWords(result)}`,
    );
  };

  const read = async (args: readonly string[], options: GitRun = {}) => {
    const result = await run(args, { timeout: READ_TIMEOUT_MS, ...options });

    if (result.ok) return result.stdout;

    throw failed(result);
  };

  /** Reads output too big to keep, like a whole history's, one record at a time. */
  const scan = async (
    args: readonly string[],
    separator: string,
    each: (record: string) => void,
  ) => {
    const result = await captureGitRecords(['--literal-pathspecs', ...args], separator, each, {
      cwd: checkout,
      timeout: SCAN_TIMEOUT_MS,
      maxBuffer: MAX_OUTPUT_BYTES,
    });

    if (!result.ok) throw failed(result);
  };

  /** The commit a name resolves to, or undefined when it names none. */
  const commitOf = async (name: string) => {
    const result = await run(
      ['rev-parse', '--verify', '--quiet', '--end-of-options', `${name}^{commit}`],
      {
        timeout: READ_TIMEOUT_MS,
      },
    );

    return result.ok ? result.stdout.trim() : undefined;
  };

  return { checkout, run, read, scan, commitOf };
};

export type Git = ReturnType<typeof gitIn>;
