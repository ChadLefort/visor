import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { finished } from 'node:stream/promises';

import {
  SHELL_PROBLEMS,
  SHELL_READ_MAX_BYTES,
  SHELL_READ_TIMEOUT_MS,
} from '@visor/shared/background/background';
import type { ShellProblem } from '@visor/shared/background/background';
import { accountLookupCommand, parseAccount } from '@visor/shared/profile/os-account.node';

import { capture } from '~/lib/processes/capture';
import { expandHome } from '~/server/files/paths';

const failure = (problem: ShellProblem = 'failed') =>
  Object.assign(
    new Error('Owner shell environment could not be loaded. Check login shell configuration.'),
    { problem },
  );

export const shellProblem = (error: unknown): ShellProblem =>
  (error instanceof Error &&
    'problem' in error &&
    SHELL_PROBLEMS.find((problem) => problem === error.problem)) ||
  'failed';

export type OwnerAccount = { username: string; home: string; shell?: string };

const ACCOUNT_NAME = /^[^\s:/\p{Cc}]{1,256}$/u;

/**
 * The owner's account from the OS directory rather than the environment: Bun's `userInfo()`
 * reads `$USER` and answers "unknown" without it, as when the Mac app starts the backend.
 */
export const resolveOwnerAccount = async (): Promise<OwnerAccount> => {
  const uid = process.getuid?.();

  if (uid === undefined) throw new Error('OS account identity is unavailable.');

  const platform = process.platform;

  if (platform !== 'darwin' && platform !== 'linux') {
    throw new Error('OS account lookup is unsupported.');
  }

  const { ok, stdout } = await capture(accountLookupCommand(platform, uid), {
    maxBuffer: 16_384,
    timeout: 5000,
    env: { LC_ALL: 'C' },
  });

  if (!ok) throw new Error('OS account lookup failed.');

  const account = parseAccount(platform, stdout, uid);
  const home = account?.home;

  if (!home || !isAbsolute(home) || /\p{Cc}/u.test(home)) {
    throw new Error('OS account home is invalid.');
  }

  if (!account.username || !ACCOUNT_NAME.test(account.username)) {
    throw new Error('OS account name is invalid.');
  }

  const canonical = await realpath(home);
  const info = await lstat(canonical);

  if (canonical === '/' || !info.isDirectory() || info.uid !== uid) {
    throw new Error('OS account home is not owned.');
  }

  const shell = account.shell && isAbsolute(account.shell) && !/\p{Cc}/u.test(account.shell);

  return {
    username: account.username,
    home: canonical,
    ...(shell ? { shell: account.shell } : {}),
  };
};

export const resolveOwnerHome = async () => (await resolveOwnerAccount()).home;

type EnvironmentOptions = {
  resolveHome?: () => Promise<string>;
  shell?: string;
  environment?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  maxBytes?: number;
};

// oxlint-disable-next-line visor/comments
// .NET's installer puts `~/.dotnet/tools` in /etc/paths.d, which macOS adds to PATH as written.
const absolutePath = (path: string, home: string) =>
  path
    .split(':')
    .map((entry) => expandHome(entry, home))
    .filter((entry) => isAbsolute(entry))
    .join(':');

export const ENVIRONMENT_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

// oxlint-disable-next-line visor/comments -- object literal assignment of __proto__ sets the prototype
/**
 * The pairs as an environment, or undefined when a name is unusable or repeats. Each is defined
 * rather than assigned, so a name like __proto__ stays a name.
 */
export const environmentFrom = (pairs: [string, string][]) => {
  const environment: NodeJS.ProcessEnv = {};

  for (const [name, value] of pairs) {
    if (!ENVIRONMENT_NAME.test(name) || Object.hasOwn(environment, name)) return undefined;

    Object.defineProperty(environment, name, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return environment;
};

// oxlint-disable-next-line visor/comments -- how bash passes a function it exports
// bash exports a function as BASH_FUNC_name%%, which only another bash can use.
const EXPORTED_FUNCTION = 'BASH_FUNC_';

const parseOwnerEnvironment = (bytes: Buffer, home: string) => {
  const env = environmentFrom(
    bytes
      .toString('utf8')
      .slice(0, -1)
      .split('\0')
      .filter((entry) => !entry.startsWith(EXPORTED_FUNCTION))
      .map((entry): [string, string] => {
        const index = entry.indexOf('=');

        return [index < 0 ? '' : entry.slice(0, index), entry.slice(index + 1)];
      }),
  );

  if (!env || env.HOME !== home || !env.PATH) return undefined;

  const path = absolutePath(env.PATH, home);

  if (!path) return undefined;

  return { ...env, PATH: path };
};

// oxlint-disable-next-line visor/comments -- what bash and dash do with a descriptor they inherit
// macOS's own bash closes 3 to 19 as it starts as a login shell. On Linux, sh can be dash, which
// can't write to a descriptor of two digits.
const ENVIRONMENT_FD = process.platform === 'darwin' ? 20 : 3;

const killShell = (child: ChildProcess) => {
  if (child.pid) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      /* Already exited. */
    }
  }
};

const watchEnvironmentShell = (
  child: ChildProcess,
  home: string,
  options: EnvironmentOptions,
  resolve: (env: NodeJS.ProcessEnv) => void,
  reject: (error: Error) => void,
) => {
  const chunks: Buffer[] = [];
  let size = 0;
  let failed = false;

  const stop = (problem?: ShellProblem) => {
    failed = true;
    clearTimeout(timer);
    killShell(child);
    reject(failure(problem));
  };

  const timer = setTimeout(() => stop('timed out'), options.timeoutMs ?? SHELL_READ_TIMEOUT_MS);
  const output = child.stdio.at(ENVIRONMENT_FD);

  if (!output || !('on' in output)) {
    clearTimeout(timer);
    stop();

    return;
  }

  output.on('data', (chunk: Buffer) => {
    size += chunk.length;

    if (size > (options.maxBytes ?? SHELL_READ_MAX_BYTES)) stop('too large');
    else chunks.push(chunk);
  });
  // oxlint-disable-next-line visor/comments -- the order Bun reports a child's exit and its output in
  // Bun can say the shell closed before the last of the environment arrives, so this waits for both.
  Promise.all([once(child, 'exit'), finished(output)]).then(
    ([[code]]) => {
      clearTimeout(timer);

      if (failed) return;

      const bytes = Buffer.concat(chunks);

      if (code !== 0 || bytes.at(-1) !== 0) return reject(failure());

      const env = parseOwnerEnvironment(bytes, home);

      if (!env) return reject(failure('unusable'));

      resolve(env);
    },
    () => {
      if (!failed) stop();
    },
  );
};

const loginShell = ({ SHELL }: NodeJS.ProcessEnv) =>
  SHELL && isAbsolute(SHELL) && !/\p{Cc}/u.test(SHELL) ? SHELL : '/bin/zsh';

export const loadOwnerEnvironment = async (
  options: EnvironmentOptions = {},
): Promise<NodeJS.ProcessEnv> => {
  const home = await (options.resolveHome ?? resolveOwnerHome)();

  if (!isAbsolute(home) || /\p{Cc}/u.test(home)) throw failure();

  const environment: NodeJS.ProcessEnv = { ...(options.environment ?? process.env), HOME: home };

  delete environment.ZDOTDIR;

  return new Promise((resolve, reject) => {
    // A dedicated descriptor keeps startup chatter (and secrets) out of logs and the transfer.
    const child = spawn(
      options.shell ?? loginShell(environment),
      ['-lic', `/usr/bin/env -0 >&${ENVIRONMENT_FD}`],
      {
        cwd: home,
        env: environment,
        detached: true,
        stdio: [...Array.from({ length: ENVIRONMENT_FD }, () => 'ignore' as const), 'pipe'],
      },
    );

    watchEnvironmentShell(child, home, options, resolve, reject);
  });
};

export const enterOwnerEnvironment = async (
  command: (shellMs: number) => string[],
  options?: EnvironmentOptions,
): Promise<never> => {
  if (!process.execve) throw new Error('Owner environment requires process replacement.');

  const started = performance.now();
  const env = await loadOwnerEnvironment(options);

  return process.execve(
    process.execPath,
    [process.execPath, ...command(performance.now() - started)],
    env,
  );
};
