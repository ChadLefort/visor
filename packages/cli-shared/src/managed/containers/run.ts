import { realpathSync } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { constants, homedir } from 'node:os';
import { join } from 'node:path';

import { execa } from 'execa';

import { ManagedError } from '../provider';

type ContainerRunOptions = {
  env?: Record<string, string>;
  input?: string;
  stream?: boolean;
  cwd?: string;
  heartbeat?: boolean;
};

export type ContainerRun = (
  command: 'docker' | 'devcontainer' | 'gh',
  args: string[],
  options?: ContainerRunOptions,
) => Promise<{ stdout: string; exitCode: number }>;

// Resolve the pinned dependency, including when invoked from an unrelated worktree.
const devcontainerCli = () => {
  try {
    return createRequire(import.meta.url).resolve('@devcontainers/cli/devcontainer.js');
  } catch {
    // Resolve beside the real binary in either a checkout or the desktop app's bin directory.
    return createRequire(realpathSync(process.execPath)).resolve(
      '@devcontainers/cli/devcontainer.js',
    );
  }
};

/** A container command that failed, with its output once credentials are taken out. */
export class ContainerFailure extends ManagedError {
  constructor(
    message: string,
    readonly output: string,
  ) {
    super(message);
  }
}

/** A container that couldn't publish a host port because something else holds it. */
export class PortConflict extends ManagedError {
  constructor() {
    super(
      'A fixed host port in this dev container config is already in use. Stop the other worktree or use Docker-assigned host ports.',
    );
  }
}

/** Where an install's registry logins live while it runs, in memory, removed when it exits. */
export const CREDENTIALS_FILE = '/dev/shm/managed-npmrc';

// Token shapes, credential assignments like an npmrc's `_authToken=…`, and `Bearer …` headers.
const CREDENTIALS =
  /\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|npm_\w{20,}|glpat-[\w-]{20,})|((?:_authToken|_auth|_password|password|passwd|token|secret|api[_-]?key)["']?\s*[=:]\s*["']?)[^\s"',]+|(\bBearer\s+)\S+/gi;

const SECRET_NAME = /token|secret|password|passwd|api_?key|auth/i;

/** `text` without the given secrets, this process's secret environment or anything credential-shaped. */
export const redact = (text: string, secrets: readonly string[] = []) =>
  [
    ...secrets,
    ...Object.entries(process.env).flatMap(([name, value]) =>
      SECRET_NAME.test(name) && value ? [value] : [],
    ),
  ]
    .filter((secret) => secret.length >= 8)
    .reduce((result, secret) => result.replaceAll(secret, '[redacted]'), text)
    .replace(
      CREDENTIALS,
      (_match, assignment?: string, bearer?: string) => `${assignment ?? bearer ?? ''}[redacted]`,
    );

// The registry logins an install reads from stdin, line by line and past each `=`.
const inputSecrets = (input = '') => input.split(/[\n=]/).map((part) => part.trim());

const forwardContainerSignals = (child: ReturnType<typeof execa>, options: ContainerRunOptions) => {
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let stopping = false;

  const signal = (name: 'SIGINT' | 'SIGTERM') => {
    if (options.heartbeat) {
      if (stopping) return;

      stopping = true;
      clearInterval(heartbeat);
      child.stdin?.end(`${name.slice(3)}\n`);
    } else {
      child.kill(name);
    }
  };

  const interrupt = () => signal('SIGINT');
  const terminate = () => signal('SIGTERM');

  if (options.heartbeat) {
    const parent = process.ppid;

    child.stdin?.on('error', () => clearInterval(heartbeat));
    child.stdin?.write(`${Buffer.from(options.input ?? '').toString('base64')}\n`);
    heartbeat = setInterval(() => {
      if (process.ppid !== parent) return terminate();

      if (!child.stdin?.writableNeedDrain) child.stdin?.write('\n');
    }, 500);
  }

  if (options.stream || options.heartbeat) {
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', terminate);
  }

  return () => {
    clearInterval(heartbeat);
    child.stdin?.destroy();
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', terminate);
  };
};

export const runContainer: ContainerRun = async (command, args, options = {}) => {
  try {
    const executable = command === 'devcontainer' ? 'node' : command;
    const argv = command === 'devcontainer' ? [devcontainerCli(), ...args] : args;

    const child = execa(executable, argv, {
      cwd: options.cwd,
      env: options.env,
      input: options.heartbeat ? undefined : options.input,
      stdin: options.heartbeat || options.input !== undefined ? 'pipe' : 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      buffer: !options.stream,
      reject: false,
      timeout: options.stream ? undefined : 12 * 60_000,
    });

    const detachSignals = forwardContainerSignals(child, options);

    try {
      if (options.stream) {
        child.stdout?.pipe(process.stdout, { end: false });
        child.stderr?.pipe(process.stderr, { end: false });
      }

      const result = await child;

      const exitCode =
        result.exitCode ?? (result.signal ? 128 + constants.signals[result.signal] : 2);

      if (!options.stream && exitCode !== 0) {
        if (
          /port.*already (?:allocated|in use)|address already in use|failed to bind host port/i.test(
            `${result.stderr ?? ''}${result.stdout ?? ''}`,
          )
        )
          throw new PortConflict();

        throw new ContainerFailure(
          'Container command failed. Check Docker Desktop, images and private package access.',
          redact(`${result.stderr ?? ''}\n${result.stdout ?? ''}`, inputSecrets(options.input)),
        );
      }

      return { stdout: result.stdout ?? '', exitCode };
    } finally {
      detachSignals();
    }
  } catch (error) {
    if (error instanceof ManagedError) throw error;

    // Docker and install errors can echo interpolated credentials or env files.
    throw new ContainerFailure(
      'Container command failed. Check Docker Desktop, images and private package access.',
      redact(String(error), inputSecrets(options.input)),
    );
  }
};

const githubToken = async (run: ContainerRun) =>
  run('gh', ['auth', 'token']).then(
    ({ stdout }) => stdout.trim(),
    () => '',
  );

const REGISTRY_LOGIN = /^\/\/[^\s=]+:(?:_authToken|_auth|_password|username)=/;

const GITHUB_PACKAGES = 'npm.pkg.github.com';

const optional = (path: string) =>
  readFile(path, 'utf8').catch(
    () => /* An optional config names no registries and holds no logins when unreadable. */ '',
  );

// A repository's own file, never a link: a committed link to the owner's ~/.npmrc would name every
// registry the owner has a login for.
const ownFile = async (path: string) =>
  (await lstat(path).then(
    (entry) => entry.isFile(),
    () => false,
  ))
    ? optional(path)
    : '';

// The registries the repository's own npm and Yarn configuration names, by host.
const repositoryRegistries = async (workspace: string) => {
  const config = `${await ownFile(join(workspace, '.npmrc'))}\n${await ownFile(join(workspace, '.yarnrc.yml'))}`;

  return new Set(
    [...config.matchAll(/(?:^|[\s"'=])(?:https?:)?\/\/([a-z0-9.-]+)/gim)].map(([, host = '']) =>
      host.toLowerCase(),
    ),
  );
};

const loginHost = (line: string) => /^\/\/([^/:\s]+)/.exec(line)?.[1]?.toLowerCase() ?? '';

/**
 * The owner's registry logins for one install, as its stdin: gh's token on the first line, then the
 * login lines from ~/.npmrc (plus GitHub Packages from gh when it has none). An install runs the
 * repository's own scripts, which can read whatever it's given, so it gets only the logins for
 * registries that repository names, and gh's token only when one of them is GitHub Packages.
 */
export const installCredentials = async (
  run: ContainerRun,
  workspace: string,
  home = homedir(),
) => {
  const registries = await repositoryRegistries(workspace);
  const token = registries.has(GITHUB_PACKAGES) ? await githubToken(run) : '';

  const logins = (await optional(join(home, '.npmrc')))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => REGISTRY_LOGIN.test(line) && registries.has(loginHost(line)));

  if (token && !logins.some((line) => loginHost(line) === GITHUB_PACKAGES))
    logins.push(`//${GITHUB_PACKAGES}/:_authToken=${token}`);

  return `${token}\n${logins.join('\n')}\n`;
};

/**
 * Wraps an install so it reads installCredentials from stdin: the token as NODE_AUTH_TOKEN, and the
 * logins in an npmrc under /dev/shm, which lives in memory and is removed when the install exits.
 */
export const withCredentials = (install: string[]) => [
  'sh',
  '-ec',
  `umask 077; f=${CREDENTIALS_FILE}; trap 'rm -f "$f"' EXIT; trap 'exit 130' INT; trap 'exit 143' TERM HUP; IFS= read -r NODE_AUTH_TOKEN || true; export NODE_AUTH_TOKEN; cat > "$f"; npm_config_userconfig="$f" "$@" & wait "$!"`,
  'install',
  ...install,
];
