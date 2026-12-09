import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { mkdir, open, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import { errorCode } from '@visor/shared/fs-errors';

import { profileDirectories } from '~/server/database/profile-paths';
import { privateStat } from '~/server/files/private-files';
import { appBundle, bundleEnvironment, runningBundle } from '~/server/runtime/app-bundle';
import type { AppBundle } from '~/server/runtime/app-bundle';

import { readyFlagSpawnedAt } from '../runtime/startup-timing';
import { installDirectories } from '../setup/search-path';
import { connectBackend, daemonFile } from './control';
import type { BackendClient } from './control';
import { loadOwnerEnvironment, resolveOwnerAccount } from './owner-environment';
import type { OwnerAccount } from './owner-environment';
import { BackendStartupRefusalError, clearStartupError, readStartupError } from './startup-error';

const logger = getLogger(['visor', 'backend', 'launch']);

export type BackendLaunchOptions = {
  root: string;
  resourcesPath: string;
  daemonPath: string;
  executable?: string;
};

type LaunchDependencies = {
  connect?: typeof connectBackend;
  account?: () => Promise<OwnerAccount>;
  spawn?: (options: BackendLaunchOptions & { log: number }) => void | Promise<void>;
  timeoutMs?: number;
  onSpawned?: () => void;
  environment?: Promise<NodeJS.ProcessEnv | undefined>;
  /**
   * The Mac app's launcher, which keeps the backend as its child so macOS judges the backend as the
   * app, with its Local Network and other permissions, after the window that started it quits.
   */
  keeper?: string;
};

const LOCALE = /^[A-Za-z0-9_.@-]{1,64}$/;

// The account's name and login shell, and the language it runs in, so the owner's shell profile,
// like a prompt that draws Unicode or reads $USER, starts in the backend as it does in a login.
const accountEnvironment = (env: NodeJS.ProcessEnv, account: OwnerAccount) => ({
  USER: account.username,
  LOGNAME: account.username,
  ...(account.shell ? { SHELL: account.shell } : {}),
  ...Object.fromEntries(
    ['LANG', 'LC_ALL', 'LC_CTYPE'].flatMap((name) => {
      const value = env[name];

      return value && LOCALE.test(value) ? [[name, value]] : [];
    }),
  ),
});

// oxlint-disable-next-line visor/comments
/**
 * `bundle.tools` names the app's bundled CLIs. Visor resolves visor directly there; the
 * directory also goes last on PATH, so agent shells fall back to it only when nothing earlier
 * provides the command. `bundle.skills` is only for setup to
 * install from; Visor reads skills from the owner's directory.
 */
export const backendEnvironment = (
  account: OwnerAccount,
  executable = process.execPath,
  env: NodeJS.ProcessEnv = process.env,
  bundle: AppBundle = {},
) => {
  const { home } = account;

  if (!isAbsolute(home) || /\p{Cc}/u.test(home)) {
    throw new Error('Backend startup requires an absolute home directory.');
  }

  if (!isAbsolute(executable) || /\p{Cc}/u.test(executable)) {
    throw new Error('Backend startup requires an absolute runtime executable.');
  }

  return {
    HOME: home,
    PATH: [
      dirname(executable),
      ...installDirectories(home),
      join(home, '.bun/bin'),
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
      ...(bundle.tools ? [bundle.tools] : []),
    ].join(':'),
    TMPDIR: tmpdir(),
    ...bundleEnvironment(bundle),
    ...accountEnvironment(env, account),
  };
};

/**
 * The owner's environment as the backend's first process would read it through the login shell,
 * so the launcher can read it while its window opens and start the backend with it. It stays in
 * memory and goes only to the backend's process.
 */
export const readBackendEnvironment = async (
  options: Pick<BackendLaunchOptions, 'resourcesPath' | 'executable'>,
  account: () => Promise<OwnerAccount> = resolveOwnerAccount,
) => {
  const owner = await account();
  const executable = options.executable ?? process.execPath;

  return loadOwnerEnvironment({
    environment: backendEnvironment(
      owner,
      executable,
      process.env,
      appBundle(options.resourcesPath),
    ),
    resolveHome: async () => owner.home,
  });
};

const rereadBackendEnvironment = async () => {
  const owner = await resolveOwnerAccount();

  return loadOwnerEnvironment({
    environment: backendEnvironment(owner, process.execPath, process.env, runningBundle()),
    resolveHome: async () => owner.home,
  });
};

/**
 * Reads the login shell again and sets what changed on this process, so what it starts next sees a
 * token or PATH the owner added since it launched, as a restart would, without one. Only the count
 * leaves; values stay in this process. A variable the shell no longer sets stays until a restart.
 */
export const refreshBackendEnvironment = async (
  read: () => Promise<NodeJS.ProcessEnv> = rereadBackendEnvironment,
  env: NodeJS.ProcessEnv = process.env,
) => {
  let changed = 0;

  for (const [name, value] of Object.entries(await read())) {
    if (value === undefined || env[name] === value) continue;

    env[name] = value;
    changed += 1;
  }

  return changed;
};

// The environment the launcher read for it, or none when it couldn't: then the backend's first
// process reads it, and says in the backend's log if the login shell fails.
const ownerEnvironment = async (environment: LaunchDependencies['environment']) => {
  try {
    return await environment;
  } catch {
    return undefined;
  }
};

const spawnDaemon = async (
  options: BackendLaunchOptions & { log: number },
  resolveAccount: () => Promise<OwnerAccount>,
  { environment: read, keeper }: Pick<LaunchDependencies, 'environment' | 'keeper'>,
) => {
  try {
    const executable = options.executable ?? process.execPath;
    const owner = await ownerEnvironment(read);

    const env =
      owner ??
      backendEnvironment(
        await resolveAccount(),
        executable,
        process.env,
        appBundle(options.resourcesPath),
      );

    // The keeper runs the Bun beside it with the rest, and stays as the backend's parent.
    const [program, ...keeping] = keeper ? [keeper, '--backend'] : [executable];

    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        program,
        [
          ...keeping,
          '--no-env-file',
          options.daemonPath,
          ...(owner ? [readyFlagSpawnedAt(DESKTOP_RUNTIME.ownerEnvironmentReady)] : []),
          '--root',
          options.root,
          '--resources',
          options.resourcesPath,
        ],
        {
          cwd: options.resourcesPath,
          env,
          detached: true,
          stdio: ['ignore', options.log, options.log],
        },
      );

      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    });
  } catch (error) {
    logger.error('The backend process could not start: {error}', { error });
    throw new Error(
      'Backend process could not start. Check the runtime executable and resource directory.',
      { cause: error },
    );
  }
};

const launchWithPrivateLog = async (
  options: BackendLaunchOptions,
  root: string,
  uid: number,
  dependencies: LaunchDependencies,
) => {
  const log = await open(
    profileDirectories(root).backendLog,
    constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW,
    0o600,
  );

  try {
    const stat = await log.stat();

    if (!stat.isFile() || stat.uid !== uid || (stat.mode & 0o077) !== 0 || stat.nlink !== 1) {
      throw new Error('Backend log is not a private owned file.');
    }

    const daemon = { ...options, root, log: log.fd };

    await (dependencies.spawn
      ? dependencies.spawn(daemon)
      : spawnDaemon(daemon, dependencies.account ?? resolveOwnerAccount, dependencies));
  } finally {
    await log.close();
  }
};

// The window opens once the backend answers, so a slow poll is time the owner waits; asking is a
// file read and, once the record is there, one local socket request.
const POLL_MS = 25;

const waitForBackend = async (
  connect: typeof connectBackend,
  identity: { root: string },
  timeoutMs: number,
  launchedAt: number,
) => {
  const deadline = Date.now() + timeoutMs;

  do {
    const client = await connect(identity);

    if (client) {
      return client;
    }

    const refusal = await readStartupError(identity.root, launchedAt);

    if (refusal) {
      await clearStartupError(identity.root).catch(() => {});
      throw new BackendStartupRefusalError(refusal);
    }

    await Bun.sleep(POLL_MS);
  } while (Date.now() < deadline);

  throw new Error(
    'Backend did not become available. Check the private backend log and port configuration.',
  );
};

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    return errorCode(error) === 'EPERM';
  }
};

// A reinstall replaces the app under a backend left running in the background, which then serves a
// page whose assets are gone. A backend from this same install path but an older file gives way; one
// run from anywhere else, like a checkout's `backend:start`, stays.
const outdated = async (backend: BackendClient, options: BackendLaunchOptions) => {
  const current = await daemonFile(options.daemonPath);

  return Boolean(
    current &&
    backend.daemon &&
    backend.daemon.path === current.path &&
    backend.daemon.file !== current.file,
  );
};

const retire = async (backend: BackendClient, timeoutMs: number) => {
  try {
    await backend.shutdown();
  } catch {
    // It only refuses when it's already stopping or broken, so it can't serve this window either.
    throw new Error('The previous backend could not stop. Quit Visor and open it again.');
  }

  const deadline = Date.now() + timeoutMs;

  while (alive(backend.pid)) {
    if (Date.now() > deadline) {
      throw new Error('The previous backend did not stop. Check the private backend log.');
    }

    await Bun.sleep(100);
  }
};

export const ensureBackend = async (
  options: BackendLaunchOptions,
  dependencies: LaunchDependencies = {},
): Promise<BackendClient> => {
  for (const path of [options.root, options.resourcesPath, options.daemonPath]) {
    if (!isAbsolute(path) || /\p{Cc}/u.test(path)) {
      throw new Error('Backend startup requires explicit absolute paths.');
    }
  }

  const uid = process.getuid?.();

  if (uid === undefined) {
    throw new Error('Backend startup requires an OS filesystem owner.');
  }

  await mkdir(options.root, { recursive: true, mode: 0o700 });
  await privateStat(options.root, 'directory', uid);

  const root = await realpath(options.root);
  const identity = { root };
  const connect = dependencies.connect ?? connectBackend;
  const existing = await connect(identity);
  const timeoutMs = dependencies.timeoutMs ?? 15_000;

  if (existing) {
    if (!(await outdated(existing, options))) return existing;

    await retire(existing, timeoutMs);
  }

  const launchedAt = Date.now();

  await clearStartupError(root).catch(() => {});
  await launchWithPrivateLog(options, root, uid, dependencies);
  dependencies.onSpawned?.();

  return waitForBackend(connect, identity, timeoutMs, launchedAt);
};
