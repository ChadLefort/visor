// What a run must stop or close before it exits: its children, and anything else it owns.
const owned = new Set<() => Promise<void>>();

// Each owned child starts detached, so its descendants share a private process group.
const signalGroup = (child: Bun.Subprocess, signal: NodeJS.Signals) => {
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error;
  }
};

export const ownChild = (child: Bun.Subprocess, grace = 15_000) => {
  let stopping: Promise<void> | undefined;

  const stop = () =>
    (stopping ??= (async () => {
      signalGroup(child, 'SIGTERM');

      const timer = setTimeout(() => signalGroup(child, 'SIGKILL'), grace);

      try {
        await child.exited;
        signalGroup(child, 'SIGKILL');
      } finally {
        clearTimeout(timer);
        owned.delete(stop);
      }
    })());

  owned.add(stop);

  return stop;
};

/**
 * Runs `command` as an owned child and answers what it printed once it exits, stopping its process
 * group either way. A failed exit throws with the end of its output, naming it `name`.
 */
export const runChild = async (
  name: string,
  command: string[],
  options: { cwd: string; env: Record<string, string | undefined> },
) => {
  const child = Bun.spawn(command, { ...options, stdout: 'pipe', stderr: 'pipe', detached: true });
  const stop = ownChild(child);

  try {
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    if (code !== 0) throw new Error(`${name} failed:\n${(stdout + stderr).slice(-4000)}`);

    return stdout;
  } finally {
    await stop();
  }
};

/** Has `close` run with the owned children's cleanup, until the returned function lets it go. */
export const ownCleanup = (close: () => Promise<void>) => {
  owned.add(close);

  return () => owned.delete(close);
};

/** Signal handlers stay installed until all cleanup finishes, including repeated signals. */
export const withSignalCleanup = async (run: () => Promise<void>) => {
  let cleaning: Promise<unknown> | undefined;

  const cleanup = () => (cleaning ??= Promise.allSettled([...owned].map((stop) => stop())));

  const interrupt = () => void cleanup().then(() => process.exit(130));
  const terminate = () => void cleanup().then(() => process.exit(143));

  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);

  try {
    await run();
  } finally {
    await cleanup();
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
  }
};
