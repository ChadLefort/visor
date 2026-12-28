import { homedir } from 'node:os';

import { system32 } from '../system/system32';

export type WslResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
};

export type WslCall = {
  args: readonly string[];
  input?: string | Blob;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type Hold = { ended: Promise<void>; tell: (line: string) => void; release: () => void };

export type Wsl = {
  run: (call: WslCall) => Promise<WslResult>;
  hold: (args: readonly string[], script: string, onLine: (line: string) => void) => Hold;
};

// oxlint-disable-next-line visor/comments -- Windows hands a program one command line, and wsl.exe splits it by rules of its own
/** What passes through wsl.exe unchanged. Anything else goes over stdin. */
export const isPlainArgument = (value: string) => /^[\w@%+=:,./-]+$/.test(value);

// oxlint-disable-next-line visor/comments -- wsl.exe before 0.64 ignores WSL_UTF8 and prints UTF-16
export const decode = (bytes: Uint8Array) =>
  new TextDecoder(bytes.includes(0) ? 'utf-16le' : 'utf8').decode(bytes);

const eachLine = async (output: ReadableStream<Uint8Array>, onLine: (line: string) => void) => {
  const text = new TextDecoder();
  let rest = '';

  for await (const chunk of output) {
    const lines = (rest + text.decode(chunk, { stream: true })).split('\n');

    rest = lines.pop() ?? '';
    lines.forEach(onLine);
  }
};

export const createWsl = (command: readonly string[] = [system32('wsl.exe')]): Wsl => {
  const commandLine = (args: readonly string[]) => {
    const refused = args.find((arg) => !isPlainArgument(arg));

    if (refused !== undefined) throw new Error(`wsl.exe can't be given the argument "${refused}".`);

    return [...command, ...args];
  };

  const options = {
    // oxlint-disable-next-line visor/comments -- Windows can't replace a folder that a program works in, and the wslhost.exe that wsl.exe starts outlives a Visor that crashed
    // Outside the app's own folder, so an update can always replace it.
    cwd: homedir(),
    env: { ...process.env, WSL_UTF8: '1' },
    windowsHide: true,
  };

  return {
    run: async ({ args, input, timeoutMs, signal }) => {
      signal?.throwIfAborted();

      const limit = AbortSignal.timeout(timeoutMs);

      const child = Bun.spawn(commandLine(args), {
        ...options,
        stdin: (typeof input === 'string' ? new Blob([input]) : input) ?? 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
      });

      const output = Promise.all([
        new Response(child.stdout).bytes(),
        new Response(child.stderr).bytes(),
      ]);

      const exitCode = await child.exited;

      signal?.throwIfAborted();

      if (limit.aborted) {
        return {
          exitCode: -1,
          stdout: '',
          stderr: `No answer in ${timeoutMs / 1000} seconds.`,
          timedOut: true,
        };
      }

      const [stdout, stderr] = await output;

      return { exitCode, stdout: decode(stdout), stderr: decode(stderr) };
    },
    hold: (args, script, onLine) => {
      const child = Bun.spawn(commandLine(args), {
        ...options,
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'ignore',
      });

      void child.stdin.write(script);
      void child.stdin.flush();

      void eachLine(child.stdout, onLine);

      return {
        ended: child.exited.then(() => {}),
        tell: (line) => {
          void child.stdin.write(`${line}\n`);
          void child.stdin.flush();
        },
        release: () => void child.stdin.end(),
      };
    },
  };
};
