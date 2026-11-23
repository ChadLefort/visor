import { WorkflowControlError } from '@visor/shared/responses';

import { captureGit } from '@/server/processes/git';

const READ_TIMEOUT_MS = 15_000;
const WRITE_TIMEOUT_MS = 120_000;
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

  const read = async (args: readonly string[], options: GitRun = {}) => {
    const result = await run(args, { timeout: READ_TIMEOUT_MS, ...options });

    if (result.ok) return result.stdout;

    if (result.overLimit)
      throw new WorkflowControlError('unavailable', 'Git answered with more than Visor reads.');

    throw new WorkflowControlError(
      'unavailable',
      result.signal ? 'Git could not answer in time.' : `Git could not answer: ${gitWords(result)}`,
    );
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

  return { checkout, run, read, commitOf };
};

export type Git = ReturnType<typeof gitIn>;
