import { capture } from '~/server/processes/capture';

const DEFAULT_TIMEOUT_MS = 250;

// oxlint-disable-next-line visor/comments -- lsof's exit code and hangs on dead mounts
// Output is kept whatever the exit code: lsof exits 1 when any part of a request fails, yet prints
// what it found. The answer can't wait for the command to exit because lsof stuck on a dead mount
// may outlast even SIGKILL.
export const runBoundedCommand = async (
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
