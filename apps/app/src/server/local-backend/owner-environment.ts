import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { finished } from 'node:stream/promises';

import { SHELL_PROBLEMS, type ShellProblem } from '@visor/shared/background';

import { capture } from '@/server/processes/capture';

const failure = (problem: ShellProblem = 'failed') =>
  Object.assign(
    new Error('Owner shell environment could not be loaded. Check login shell configuration.'),
    { problem },
  );

/** The reason a read of the login shell failed, when it's one of ours. */
export const shellProblem = (error: unknown): ShellProblem =>
  (error instanceof Error &&
    'problem' in error &&
    SHELL_PROBLEMS.find((problem) => problem === error.problem)) ||
  'failed';

export type OwnerAccount = { username: string; home: string; shell?: string };

const ACCOUNT_NAME = /^[^\s:/\p{Cc}]{1,256}$/u;

const parseAccount = (platform: 'darwin' | 'linux', stdout: string, uid: number) => {
  const lines = stdout.trim().split('\n');

  if (platform === 'linux') {
    const fields = lines[0]?.split(':');

    return lines.length === 1 && fields?.length === 7 && fields[2] === String(uid)
      ? { username: fields[0], home: fields[5], shell: fields[6] }
      : undefined;
  }

  const field = (name: string) => {
    const found = lines.filter((line) => line.startsWith(`${name}: `));

    return found.length === 1 ? found[0]?.slice(name.length + 2) : undefined;
  };

  return field('uid') === String(uid)
    ? { username: field('name'), home: field('dir'), shell: field('shell') }
    : undefined;
};

/**
 * The owner's account from the OS directory rather than the environment: Bun's `userInfo()`
 * reads `$USER` and answers "unknown" without it, as when the Mac app starts the backend.
 */
export const resolveOwnerAccount = async (): Promise<OwnerAccount> => {
  const uid = process.getuid?.();

  if (uid === undefined) throw new Error('OS account identity is unavailable.');

  const platform = process.platform;

  if (platform !== 'darwin' && platform !== 'linux')
    throw new Error('OS account lookup is unsupported.');

  const { ok, stdout } = await capture(
    platform === 'darwin'
      ? ['/usr/bin/dscacheutil', '-q', 'user', '-a', 'uid', String(uid)]
      : ['/usr/bin/getent', 'passwd', String(uid)],
    { maxBuffer: 16384, timeout: 5000, env: { LC_ALL: 'C' } },
  );

  if (!ok) throw new Error('OS account lookup failed.');

  const account = parseAccount(platform, stdout, uid);
  const home = account?.home;

  if (!home || !isAbsolute(home) || /\p{Cc}/u.test(home))
    throw new Error('OS account home is invalid.');

  if (!account.username || !ACCOUNT_NAME.test(account.username))
    throw new Error('OS account name is invalid.');

  const canonical = await realpath(home);
  const info = await lstat(canonical);

  if (canonical === '/' || !info.isDirectory() || info.uid !== uid)
    throw new Error('OS account home is not owned.');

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

// .NET's installer puts `~/.dotnet/tools` in /etc/paths.d, which macOS adds to PATH as written. A
// leading ~ is the home folder; any other relative entry would depend on the working directory,
// so it's dropped.
const absolutePath = (path: string, home: string) =>
  path
    .split(':')
    .map((entry) => (entry === '~' || entry.startsWith('~/') ? join(home, entry.slice(1)) : entry))
    .filter((entry) => isAbsolute(entry))
    .join(':');

const parseOwnerEnvironment = (bytes: Buffer, home: string) => {
  const env: NodeJS.ProcessEnv = {};

  for (const entry of bytes.toString('utf8').slice(0, -1).split('\0')) {
    const index = entry.indexOf('=');
    const key = entry.slice(0, index);

    if (index < 1 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || Object.hasOwn(env, key))
      return undefined;

    Object.defineProperty(env, key, {
      value: entry.slice(index + 1),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  if (env.HOME !== home || !env.PATH) return undefined;

  const path = absolutePath(env.PATH, home);

  if (!path) return undefined;

  return { ...env, PATH: path };
};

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

  const timer = setTimeout(() => stop('timed out'), options.timeoutMs ?? 15000);
  const output = child.stdio[3];

  if (!output || !('on' in output)) {
    clearTimeout(timer);
    stop();

    return;
  }

  output.on('data', (chunk: Buffer) => {
    size += chunk.length;

    if (size > (options.maxBytes ?? 1024 * 1024)) stop('too large');
    else chunks.push(chunk);
  });
  // Bun can say the shell closed before the last of descriptor 3 arrives, so this waits for both.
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

// The launcher hands the backend the account's login shell as SHELL; zsh is macOS's default.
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
    const child = spawn(options.shell ?? loginShell(environment), ['-lic', '/usr/bin/env -0 >&3'], {
      cwd: home,
      env: environment,
      detached: true,
      stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
    });

    watchEnvironmentShell(child, home, options, resolve, reject);
  });
};

/** Replaces this process with `command`, which learns how long the login shell took. */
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
