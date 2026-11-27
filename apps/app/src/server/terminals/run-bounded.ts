const DEFAULT_TIMEOUT_MS = 250;

export const runBoundedCommand = async (
  argv: string[],
  {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    env,
  }: { timeoutMs?: number; env?: Record<string, string | undefined> } = {},
): Promise<string | undefined> => {
  let proc: ReturnType<typeof Bun.spawn> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    proc = Bun.spawn(argv, { stdout: 'pipe', stderr: 'ignore', ...(env ? { env } : {}) });

    const stdout = proc.stdout;

    if (!stdout || typeof stdout === 'number') return undefined;

    return await Promise.race([
      new Response(stdout).text(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
          proc?.kill();
          resolve(undefined);
        }, timeoutMs);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
};
