import { killWithGrace, signalGroup } from '@/lib/process-termination.server';
export type CaptureOptions = {
  cwd?: string;
  /**
   * Without one the command gets Visor's environment as it is now. `Bun.spawn` alone would use the
   * one Visor started with, missing the owner's login shell PATH and the rest loaded since.
   */
  env?: Record<string, string | undefined>;
  /** What the command reads on stdin; without it, stdin is closed. */
  input?: string;
  timeout?: number;
  signal?: AbortSignal;
  /** The most stdout or stderr may print before the command is stopped and `overLimit` is set. */
  maxBuffer?: number;
  stderr?: 'pipe' | 'ignore' | 'inherit';
};

// A stopped command gets this long after SIGTERM before SIGKILL, and once a command exits,
// whatever it started that still holds its pipes gets this long before they're let go.
const KILL_GRACE = 1000;
const DRAIN_LIMIT = 1000;

type Child = Bun.Subprocess<'ignore' | Blob, 'pipe', 'pipe' | 'ignore' | 'inherit'>;

// Reads a pipe until it closes or is let go, keeping no more than one chunk past `limit`.
const collect = (stream: unknown, limit: number, overLimit: () => void) => {
  if (!(stream instanceof ReadableStream)) return { bytes: Promise.resolve(new Uint8Array()) };

  const reader: ReadableStreamDefaultReader<Uint8Array> = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  const read = async () => {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      if (size > limit) continue;

      chunks.push(chunk.value);
      size += chunk.value.length;

      if (size > limit) overLimit();
    }
  };

  return {
    bytes: read()
      .catch(
        () =>
          /* Preserve output collected before cancellation or a broken process pipe. */ undefined,
      )
      .then(() => Bun.concatArrayBuffers(chunks, Infinity, true)),
    release: () =>
      reader
        .cancel()
        .catch(() => /* A stopped child may already have closed its output stream. */ undefined),
  };
};

const controlProcess = (child: Child, timeout?: number, signal?: AbortSignal) => {
  const timers: ReturnType<typeof setTimeout>[] = [];
  let stopped = false;

  // Kept apart from how it exits, so a command that was stopped is never `ok`, whatever it says.
  const stop = () => {
    if (stopped) return;

    stopped = true;
    timers.push(killWithGrace((signal) => signalGroup(child, signal), KILL_GRACE));
  };

  if (timeout !== undefined) timers.push(setTimeout(stop, timeout));

  signal?.addEventListener('abort', stop, { once: true });

  if (signal?.aborted) stop();

  return {
    stop,
    stopped: () => stopped,
    releaseAfterExit: (release: () => void) => {
      timers.push(setTimeout(release, DRAIN_LIMIT));
    },
    dispose: () => {
      for (const timer of timers) clearTimeout(timer);

      signal?.removeEventListener('abort', stop);

      // Anything it started that shrugged off SIGTERM goes now rather than after the grace.
      if (stopped) signalGroup(child, 'SIGKILL');
    },
  };
};

/**
 * Runs a command to the end, never through a shell, and collects what it printed. Bun's shell
 * fits none of Visor's callers: it hands over Visor's stdin and has no timeout, signal or output limit.
 */
export const captureBytes = async (
  command: readonly string[],
  {
    input,
    stderr = 'pipe',
    env = process.env,
    cwd,
    timeout,
    signal,
    maxBuffer = Infinity,
  }: CaptureOptions = {},
) => {
  const child: Child = Bun.spawn([...command], {
    cwd,
    env,
    detached: true,
    stdin: input === undefined ? 'ignore' : new Blob([input]),
    stdout: 'pipe',
    stderr,
  });

  const control = controlProcess(child, timeout, signal);
  let overLimit = false;

  const over = () => {
    overLimit = true;
    control.stop();
  };

  // Both pipes drain together, so a full stderr can't stall the command while stdout is read.
  const out = collect(child.stdout, maxBuffer, over);
  const err = collect(child.stderr, maxBuffer, over);

  try {
    const code = await child.exited;

    control.releaseAfterExit(() => {
      void out.release?.();
      void err.release?.();
    });

    const [stdout, stderrBytes] = await Promise.all([out.bytes, err.bytes]);

    return {
      /** The exit code, or 128 plus the signal's number when one stopped it. */
      code,
      signal: child.signalCode,
      overLimit,
      ok: code === 0 && !control.stopped(),
      stdout,
      stderr: stderrBytes,
    };
  } finally {
    control.dispose();
  }
};

/**
 * Runs a command to the end like `captureBytes`, handing `each` its stdout one record at a time, as
 * `separator` ends them, so output of any size is read without being kept. `stdout` stays empty.
 */
export const captureRecords = async (
  command: readonly string[],
  separator: string,
  each: (record: string) => void,
  {
    stderr = 'pipe',
    env = process.env,
    cwd,
    timeout,
    signal,
    maxBuffer = Infinity,
  }: CaptureOptions = {},
) => {
  const child: Child = Bun.spawn([...command], {
    cwd,
    env,
    detached: true,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr,
  });

  const control = controlProcess(child, timeout, signal);
  let overLimit = false;

  const err = collect(child.stderr, maxBuffer, () => {
    overLimit = true;
    control.stop();
  });

  const decoder = new TextDecoder();

  // A record split across chunks waits for the rest of it.
  const read = async () => {
    let rest = '';

    for await (const chunk of child.stdout) {
      const records = (rest + decoder.decode(chunk, { stream: true })).split(separator);

      rest = records.pop() ?? '';

      for (const record of records) each(record);
    }

    rest += decoder.decode();

    if (rest) each(rest);
  };

  try {
    const [code] = await Promise.all([child.exited, read()]);

    control.releaseAfterExit(() => void err.release?.());

    return {
      code,
      signal: child.signalCode,
      overLimit,
      ok: code === 0 && !control.stopped(),
      stdout: '',
      stderr: new TextDecoder().decode(await err.bytes),
    };
  } finally {
    control.dispose();
  }
};

/** `captureBytes` with both streams as text. */
export const capture = async (command: readonly string[], options?: CaptureOptions) => {
  const result = await captureBytes(command, options);
  const decoder = new TextDecoder();

  return {
    ...result,
    stdout: decoder.decode(result.stdout),
    stderr: decoder.decode(result.stderr),
  };
};
